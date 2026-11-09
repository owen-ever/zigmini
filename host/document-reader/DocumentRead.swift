import Foundation
import PDFKit
import CoreGraphics
import CoreText
import Vision
import ImageIO
import CryptoKit
import Darwin

// SIZE_OK: T4's frozen ownership allows only this native module and its document-only entrypoint.
// Parsing never receives a pathname, URL, password, authority or caller-selected sandbox policy.
enum DocumentReadFailure: Error {
    case failed(HelperFailureCode)
    case isolation
}
enum DocumentRead {
    static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
    static func event(_ stage: String, page: Int = 0) {
        let value = "{\"stage\":\"\(stage)\",\"page\":\(page)}\n"
        FileHandle.standardError.write(Data(value.utf8))
    }
    static func recognizer() throws -> VNRecognizeTextRequest {
        for revision in VNRecognizeTextRequest.supportedRevisions.sorted(by: >) {
            let request = VNRecognizeTextRequest()
            request.revision = revision
            request.recognitionLevel = .accurate
            let supported = try request.supportedRecognitionLanguages()
            if supported.contains("ko-KR") && supported.contains("en-US") {
                request.recognitionLanguages = ["ko-KR", "en-US"]
                request.usesLanguageCorrection = true
                return request
            }
        }
        throw DocumentReadFailure.failed(.ocrFailed)
    }
    static func bitmap(width: Int, height: Int) throws -> CGContext {
        guard width > 0, height > 0, width <= 12_000_000 / height,
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
            throw DocumentReadFailure.failed(.processingLimit)
        }
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        return context
    }
    static func recognize(_ image: CGImage, with request: VNRecognizeTextRequest) throws -> String {
        do {
            try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
            guard let observations = request.results else { throw DocumentReadFailure.failed(.ocrFailed) }
            return observations.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
        } catch {
            throw DocumentReadFailure.failed(.ocrFailed)
        }
    }
    // Only fixed trusted data is touched here. No stdin access, document-dependent options or output.
    // This initializes lazily loaded font/recognition resources before narrowing the process.
    static func bootstrap() throws -> VNRecognizeTextRequest {
        event("bootstrap-languages")
        let request = try recognizer()
        event("bootstrap-font")
        let context = try bitmap(width: 1200, height: 400)
        let font = CTFontCreateWithName("AppleSDGothicNeo-Regular" as CFString, 48, nil)
        let line = CTLineCreateWithAttributedString(NSAttributedString(
            string: "TRUSTED BOOTSTRAP 파란 하늘", attributes: [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)
            ]))
        context.textPosition = CGPoint(x: 40, y: 180)
        CTLineDraw(line, context)
        guard let image = context.makeImage() else { throw DocumentReadFailure.failed(.ocrFailed) }
        event("bootstrap-recognize")
        _ = try recognize(image, with: request)
        event("bootstrap-complete")
        return request
    }
    static func raster(_ page: PDFPage, ocr: Bool) throws -> CGImage {
        let bounds = page.bounds(for: .mediaBox)
        guard bounds.width.isFinite, bounds.height.isFinite, bounds.width > 0, bounds.height > 0 else {
            throw DocumentReadFailure.failed(.invalidPDF)
        }
        let rotated = abs(page.rotation % 180) == 90
        let width = rotated ? bounds.height : bounds.width
        let height = rotated ? bounds.width : bounds.height
        let scale = ocr ? 300.0 / 72.0 : min(1, 1568 / max(width, height))
        let w = ceil(width * scale), h = ceil(height * scale)
        guard w.isFinite, h.isFinite, w >= 1, h >= 1, w * h <= 12_000_000,
              w <= 12_000_000, h <= 12_000_000 else { throw DocumentReadFailure.failed(.processingLimit) }
        let context = try bitmap(width: Int(w), height: Int(h))
        guard let reference = page.pageRef else { throw DocumentReadFailure.failed(.invalidPDF) }
        let destination = CGRect(x: 0, y: 0, width: w, height: h)
        context.concatenate(reference.getDrawingTransform(.mediaBox, rect: destination, rotate: 0, preserveAspectRatio: true))
        context.drawPDFPage(reference)
        guard let image = context.makeImage() else { throw DocumentReadFailure.failed(.processingLimit) }
        return image
    }
    static func jpeg(_ image: CGImage) throws -> Data {
        let result = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(result, "public.jpeg" as CFString, 1, nil) else {
            throw DocumentReadFailure.failed(.processingLimit)
        }
        CGImageDestinationAddImage(destination, image,
            [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
        guard CGImageDestinationFinalize(destination), result.length <= HelperLimits.imageBytes else {
            throw DocumentReadFailure.failed(.processingLimit)
        }
        return result as Data
    }
    static func decode(_ bytes: Data, encoding: DocumentEncoding?) throws -> String {
        let values = [UInt8](bytes.prefix(3))
        var bom: DocumentEncoding?, skip = 0
        if values.starts(with: [0xef, 0xbb, 0xbf]) { bom = .utf8; skip = 3 }
        else if values.starts(with: [0xff, 0xfe]) { bom = .utf16le; skip = 2 }
        else if values.starts(with: [0xfe, 0xff]) { bom = .utf16be; skip = 2 }
        if let bom, let encoding, bom != encoding { throw DocumentReadFailure.failed(.unsupportedEncoding) }
        let selected = encoding ?? bom ?? .utf8
        let native: String.Encoding
        switch selected {
        case .utf8: native = .utf8
        case .utf16le: native = .utf16LittleEndian
        case .utf16be: native = .utf16BigEndian
        case .eucKR:
            native = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(
                CFStringEncoding(CFStringEncodings.EUC_KR.rawValue)))
        case .cp949:
            native = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(
                CFStringEncoding(CFStringEncodings.dosKorean.rawValue)))
        }
        let data = bytes.dropFirst(skip)
        guard let text = String(data: data, encoding: native),
              !text.contains("\0"), let roundtrip = text.data(using: native, allowLossyConversion: false),
              roundtrip == data else {
            throw DocumentReadFailure.failed(encoding == nil && bom == nil ? .encodingRequired : .unsupportedEncoding)
        }
        return text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    }
    // Vision also reads a page's selectable text. Only whole lines the native text lacks are new content.
    static func addedLines(_ recognized: String, beyond native: String) -> String {
        let squash = { (line: Substring) in line.filter { !$0.isWhitespace }.lowercased() }
        let known = Set(native.split(separator: "\n").map(squash))
        return recognized.split(separator: "\n").filter { !known.contains(squash($0)) }.joined(separator: "\n")
    }
    static func handle(_ request: DocumentRequest, recognizer: VNRecognizeTextRequest?,
                       emit: (HelperFrame) throws -> Void) throws {
        let original = try request.originalBytes()
        if request.options.format != .pdf {
            guard request.options.format != .html,
                  request.operation == .text || request.operation == .inspect else {
                throw HelperProtocolError.invalidOperation
            }
            let text = try decode(original, encoding: request.options.encoding)
            if request.operation == .inspect {
                try emit(.documentComplete(DocumentComplete(requestId: request.requestId,
                    originalSha256: digest(original), representationSha256: digest(Data(text.utf8)),
                    coverage: DocumentCoverage(totalPages: 1, pages: [PageCoverage(page: 1, representation: .nativeText)]),
                    content: [])))
            } else {
                try emit(PreparedDocumentText(pages: [PreparedTextPage(page: 1, representation: .nativeText, text: text)]).frame(for: request))
            }
            return
        }
        guard original.starts(with: Data("%PDF-".utf8)), let pdf = PDFDocument(data: original) else {
            throw DocumentReadFailure.failed(.invalidPDF)
        }
        guard !pdf.isLocked else { throw DocumentReadFailure.failed(.passwordRequired) }
        guard pdf.pageCount > 0 else { throw DocumentReadFailure.failed(.invalidPDF) }
        guard pdf.pageCount <= 300 else { throw DocumentReadFailure.failed(.processingLimit) }
        var prepared: [PreparedTextPage] = [], coverage: [PageCoverage] = [], images: [HelperContent] = []
        var bytes = 0
        let first = request.options.firstPage ?? 1
        let end = min(first + (request.options.pageLimit ?? 2), pdf.pageCount + 1)
        // A text or OCR call without a range reads the whole document. Pages always use a range.
        let ranged = request.operation == .pages || (request.operation != .inspect
            && (request.options.firstPage != nil || request.options.pageLimit != nil))
        if ranged && first >= end { throw HelperProtocolError.invalidBounds }
        for index in 0..<pdf.pageCount {
            if ranged && !(first..<end).contains(index + 1) { continue }
            try autoreleasepool {
                event("page-start", page: index + 1)
                defer { event("page-end", page: index + 1) }
                guard let page = pdf.page(at: index) else { throw DocumentReadFailure.failed(.invalidPDF) }
                let native = (page.string ?? "").replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
                guard !native.contains("\0") else { throw DocumentReadFailure.failed(.invalidPDF) }
                if request.operation == .pages {
                    let image = try raster(page, ocr: false)
                    let data = try jpeg(image)
                    images.append(.image(HelperImage(data: data.base64EncodedString(), mimeType: .jpeg)))
                    coverage.append(PageCoverage(page: index + 1, representation: .renderedImage))
                    return
                }
                var text = native, representation: PageRepresentation = .nativeText
                if request.operation == .ocr {
                    guard let recognizer else { throw DocumentReadFailure.failed(.ocrFailed) }
                    event("ocr", page: index + 1)
                    let recognized = try recognize(raster(page, ocr: true), with: recognizer)
                    text = "[Page \(index + 1) native]\n\(native)\n[Page \(index + 1) OCR]\n\(addedLines(recognized, beyond: native))\n"
                    representation = .ocrText
                }
                // Empty native text is not a verified blank page. It remains native-text.
                if request.operation != .ocr && !native.isEmpty { text = "[Page \(index + 1) native]\n\(native)\n" }
                bytes += text.utf8.count
                guard bytes <= HelperLimits.preparedTextBytes else { throw DocumentReadFailure.failed(.processingLimit) }
                prepared.append(PreparedTextPage(page: index + 1, representation: representation, text: text))
                coverage.append(PageCoverage(page: index + 1,
                    representation: request.operation == .inspect && native.isEmpty ? .renderedImage : representation))
            }
        }
        switch request.operation {
        case .text, .ocr:
            try emit(PreparedDocumentText(pages: prepared, totalPages: pdf.pageCount).frame(for: request))
        case .inspect:
            let representation = try PreparedDocumentText(pages: prepared)
            try emit(.documentComplete(DocumentComplete(requestId: request.requestId, originalSha256: digest(original),
                representationSha256: representation.sha256,
                coverage: DocumentCoverage(totalPages: pdf.pageCount, pages: coverage), content: [])))
        case .pages:
            let imageData = images.compactMap { item -> Data? in
                if case .image(let image) = item { return Data(base64Encoded: image.data) }
                return nil
            }.reduce(into: Data()) { $0.append($1) }
            try emit(.documentComplete(DocumentComplete(requestId: request.requestId, originalSha256: digest(original),
                representationSha256: digest(imageData), coverage: DocumentCoverage(totalPages: pdf.pageCount, pages: coverage),
                content: images)))
        }
    }
}

#if DOCUMENT_READER_MAIN
// Custom kernel policy is installed after trusted framework bootstrap, strictly before readRequest.
// No App Sandbox bundle, protected container, external files, networking or native output directory.
@_silgen_name("sandbox_init")
private func documentSandboxInit(_ profile: UnsafePointer<CChar>, _ flags: UInt64,
                                 _ error: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>) -> Int32
@_silgen_name("sandbox_free_error")
private func documentSandboxFreeError(_ error: UnsafeMutablePointer<CChar>?)

@main struct DocumentReaderEntrypoint {
    // Vision's precompiled runtime reopens its per-executable model cache and the Neural Engine
    // client after bootstrap when a page size differs. Those two grants exist only for OCR.
    static func ocrRules() throws -> String {
        guard let entry = getpwuid(getuid()), let home = entry.pointee.pw_dir else { throw DocumentReadFailure.isolation }
        let quoted = URL(fileURLWithPath: String(cString: home)).appendingPathComponent("Library/Caches")
            .appendingPathComponent(ProcessInfo.processInfo.processName)
            .appendingPathComponent("com.apple.e5rt.e5bundlecache").resolvingSymlinksInPath().path
            .replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        return "(allow file-read* (subpath \"\(quoted)\"))\n(allow iokit-open (iokit-user-client-class \"H11ANEInDirectPathClient\"))\n"
    }
    static func isolate(ocr: Bool) throws {
        let profile = """
        (version 1)
        (deny default)
        (allow signal (target self))
        (allow sysctl-read)
        (allow file-read-metadata)
        (allow file-read* (subpath "/System") (subpath "/usr/lib") (subpath "/usr/share")
          (subpath "/Library/Fonts") (literal "/dev/null") (literal "/dev/random") (literal "/dev/urandom"))
        (allow file-map-executable (subpath "/System") (subpath "/usr/lib"))
        (allow mach-lookup (global-name "com.apple.system.logger") (global-name "com.apple.logd")
          (global-name "com.apple.FontObjectsServer") (global-name "com.apple.fonts")
          (global-name "com.apple.cfprefsd.agent") (global-name "com.apple.cfprefsd.daemon")
          (global-name "com.apple.securityd.xpc") (global-name "com.apple.trustd.agent"))

        """ + (ocr ? try ocrRules() : "")
        var error: UnsafeMutablePointer<CChar>?
        let result = profile.withCString { documentSandboxInit($0, 0, &error) }
        defer { documentSandboxFreeError(error) }
        guard result == 0 else { throw DocumentReadFailure.isolation }
        DocumentRead.event("isolated")
    }
    // Package gate. Fixed synthetic data only: it reads no stdin, user path or document.
    static func selfTest() -> Never {
        var korean = false, english = false
        for revision in VNRecognizeTextRequest.supportedRevisions {
            let request = VNRecognizeTextRequest()
            request.revision = revision
            request.recognitionLevel = .accurate
            guard let supported = try? request.supportedRecognitionLanguages() else { continue }
            korean = korean || supported.contains("ko-KR")
            english = english || supported.contains("en-US")
        }
        let recognizer = try? DocumentRead.bootstrap()
        var sandbox = false
        if (try? isolate(ocr: recognizer != nil)) != nil {
            let descriptor = open("/private/etc/hosts", O_RDONLY)
            sandbox = descriptor < 0 && (errno == EPERM || errno == EACCES)
            if descriptor >= 0 { close(descriptor) }
        }
        let bytes = NSMutableData()
        var box = CGRect(x: 0, y: 0, width: 72, height: 72)
        var pdfkit = false
        if let consumer = CGDataConsumer(data: bytes), let context = CGContext(consumer: consumer, mediaBox: &box, nil) {
            context.beginPDFPage(nil)
            context.endPDFPage()
            context.closePDF()
            pdfkit = PDFDocument(data: bytes as Data)?.pageCount == 1
        }
        var recognized = false
        if let recognizer, let image = (try? DocumentRead.bitmap(width: 200, height: 80))?.makeImage() {
            recognized = (try? DocumentRead.recognize(image, with: recognizer)) != nil
        }
        let ok = pdfkit && sandbox && recognized && korean && english
        print("{\"type\":\"self-test\",\"version\":1,\"pdfkit\":\(pdfkit),\"ocr\":{\"revision\":\(recognizer?.revision ?? 0),\"recognized\":\(recognized),\"ko-KR\":\(korean),\"en-US\":\(english)},\"sandbox\":\(sandbox),\"ok\":\(ok)}")
        exit(ok ? 0 : 1)
    }
    static func main() {
        do {
            let arguments = Array(CommandLine.arguments.dropFirst())
            if arguments == ["--self-test"] {
                alarm(60)
                selfTest()
            }
            guard arguments.isEmpty || arguments == ["--ocr"] || arguments == ["--isolation-probe"]
                    || arguments == ["--isolation-probe", "--ocr"] else { exit(64) }
            alarm(60)
            // The trusted supervisor selects this fixed nonpath mode, not document content.
            // Vision routes do not recognize even synthetic bootstrap images.
            let ocr = arguments.contains("--ocr")
            let recognizer = ocr ? try DocumentRead.bootstrap() : nil
            try isolate(ocr: ocr)
            alarm(0)
            if let recognizer {
                FileHandle.standardError.write(Data(
                    "{\"stage\":\"ocr-config\",\"revision\":\(recognizer.revision),\"languages\":[\"ko-KR\",\"en-US\"]}\n".utf8))
            }
            #if DOCUMENT_READER_TESTING
            if CommandLine.arguments.dropFirst().first == "--isolation-probe" {
                guard let path = ProcessInfo.processInfo.environment["DOCUMENT_OWNED_PROBE"] else { exit(70) }
                let fd = open(path, O_RDONLY | O_NOFOLLOW)
                let fileDenied = fd < 0 && (errno == EPERM || errno == EACCES)
                if fd >= 0 { close(fd) }
                let descriptor = socket(AF_INET, SOCK_STREAM, 0)
                var networkDenied = descriptor < 0 && (errno == EPERM || errno == EACCES)
                if descriptor >= 0 {
                    var address = sockaddr_in()
                    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
                    address.sin_family = sa_family_t(AF_INET); address.sin_port = UInt16(9).bigEndian
                    address.sin_addr.s_addr = inet_addr("127.0.0.1")
                    let result = withUnsafePointer(to: &address) {
                        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                            connect(descriptor, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                        }
                    }
                    networkDenied = result < 0 && (errno == EPERM || errno == EACCES)
                    close(descriptor)
                }
                print("{\"fileDenied\":\(fileDenied),\"networkDenied\":\(networkDenied)}")
                exit(fileDenied && networkDenied ? 0 : 71)
            }
            #endif
            let request = try HelperCodec.readRequest(from: .standardInput, privilege: .document)
            guard case .document(let document) = request else { throw HelperProtocolError.wrongPrivilege }
            let writer = try HelperFrameWriter(request: request, output: .standardOutput)
            do {
                try DocumentRead.handle(document, recognizer: recognizer, emit: writer.emit)
                try writer.finish()
            } catch DocumentReadFailure.failed(let code) {
                try writer.emit(.error(HelperFailure(requestId: document.requestId, code: code)))
                try writer.finish()
                exit(2)
            }
        } catch {
            // Boundary diagnostics contain only typed stage names, never input, paths or OS identity.
            DocumentRead.event(error is DocumentReadFailure ? "native-initialization-failed" : "invalid-request")
            exit(70)
        }
    }
}
#endif
