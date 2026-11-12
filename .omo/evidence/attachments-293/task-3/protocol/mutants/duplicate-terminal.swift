import Foundation
import CryptoKit

// SIZE_OK: the T3 shared-file freeze requires the entire native wire seam in this file.
// No selector, document parser, authorization, sandbox, or process supervisor lives here.
enum HelperProtocolError: String, Error {
    case invalidJSON = "invalid_json"
    case invalidShape = "invalid_shape"
    case invalidOperation = "invalid_operation"
    case wrongPrivilege = "wrong_privilege"
    case invalidIdentity = "invalid_identity"
    case invalidBounds = "invalid_bounds"
    case invalidBase64 = "invalid_base64"
    case requestMismatch = "request_mismatch"
    case terminalState = "terminal_state"
    case missingTerminal = "missing_terminal"
    case invalidSequence = "invalid_sequence"
    case invalidSnapshot = "invalid_snapshot"
}

enum HelperPrivilege: String {
    case selector, document
    init(argument: String) throws {
        guard let value = Self(rawValue: argument) else { throw HelperProtocolError.wrongPrivilege }
        self = value
    }
}

enum HelperLimits {
    static let originalBytes = 10 * 1024 * 1024
    static let requestBytes = 13_981_016 + 65_536
    static let streamBytes = 16 * 1024 * 1024
    static let frameBytes = 16 * 1024 * 1024
    static let textBytes = 48 * 1024
    static let imageBytes = 4 * 1024 * 1024
}

struct NativeIdentity: Codable, Equatable {
    let device: String
    let inode: String
    let size: Int
    let mtimeNs: String
    let ctimeNs: String
    let nlink: Int

    func validate() throws {
        guard let dev = Int32(device), String(dev) == device,
              let ino = UInt64(inode), String(ino) == inode,
              Self.validNanoseconds(mtimeNs), Self.validNanoseconds(ctimeNs),
              (1...HelperLimits.originalBytes).contains(size), nlink == 1 else {
            throw HelperProtocolError.invalidIdentity
        }
    }

    private static func validNanoseconds(_ value: String) -> Bool {
        guard HelperCodec.matches(value, #"^(?:0|-?[1-9][0-9]*)$"#) else { return false }
        let negative = value.hasPrefix("-")
        let magnitude = negative ? String(value.dropFirst()) : value
        let maximum = negative ? "9223372036854775808000000000" : "9223372036854775807999999999"
        return magnitude.count < maximum.count || (magnitude.count == maximum.count && magnitude <= maximum)
    }

    // time_t * 1e9 must never be computed in Int64 or Double.
    static func nanoseconds(seconds: Int64, nanoseconds: Int) throws -> String {
        guard (0..<1_000_000_000).contains(nanoseconds) else { throw HelperProtocolError.invalidIdentity }
        let negative = seconds < 0
        let magnitude = seconds.magnitude - (negative && nanoseconds > 0 ? 1 : 0)
        let fraction = negative && nanoseconds > 0 ? 1_000_000_000 - nanoseconds : nanoseconds
        let joined = String(magnitude) + String(repeating: "0", count: 9 - String(fraction).count) + String(fraction)
        let trimmed = joined.drop(while: { $0 == "0" })
        return trimmed.isEmpty ? "0" : (negative ? "-" : "") + trimmed
    }
}

enum SelectorOperation: String, Codable { case list = "selector.list", snapshot = "selector.snapshot" }
enum SelectorRoot: String, Codable { case home, computer, downloads }
struct SelectorRequest: Codable {
    let version: Int
    let requestId: String
    let operation: SelectorOperation
    let root: SelectorRoot
    let segments: [String]
    let showHidden: Bool?
    let query: String?
    let afterName: String?
    let expectedIdentity: NativeIdentity?
}

enum DocumentOperation: String, Codable {
    case inspect = "document.inspect", text = "document.text", pages = "document.pages", ocr = "document.ocr"
}
enum DocumentFormat: String, Codable { case html, md, txt, pdf }
enum DocumentEncoding: String, Codable {
    case utf8 = "utf-8", utf16le = "utf-16le", utf16be = "utf-16be", eucKR = "euc-kr", cp949
}
struct DocumentOptions: Codable {
    let format: DocumentFormat
    let encoding: DocumentEncoding?
    let firstPage: Int?
    let pageLimit: Int?
    let lineLimit: Int?
}
struct DocumentRequest: Codable {
    let version: Int
    let requestId: String
    let operation: DocumentOperation
    let originalBase64: String
    let options: DocumentOptions
    func originalBytes() throws -> Data {
        try HelperCodec.base64(originalBase64, maximum: HelperLimits.originalBytes)
    }
}

private enum Discriminator: String, CodingKey { case operation, type }
enum HelperRequest: Codable {
    case selector(SelectorRequest), document(DocumentRequest)
    var requestId: String {
        switch self { case .selector(let value): return value.requestId; case .document(let value): return value.requestId }
    }
    init(from decoder: Decoder) throws {
        let operation = try decoder.container(keyedBy: Discriminator.self).decode(String.self, forKey: .operation)
        switch operation {
        case "selector.list", "selector.snapshot": self = .selector(try SelectorRequest(from: decoder))
        case "document.inspect", "document.text", "document.pages", "document.ocr": self = .document(try DocumentRequest(from: decoder))
        default: throw HelperProtocolError.invalidOperation
        }
    }
    func encode(to encoder: Encoder) throws {
        switch self { case .selector(let value): try value.encode(to: encoder); case .document(let value): try value.encode(to: encoder) }
    }
}

enum NativeEntryKind: String, Codable { case directory, file, disabled }
struct NativeEntry: Codable {
    let name: String
    let kind: NativeEntryKind
    let identity: NativeIdentity?
    let selectable: Bool
    let reason: String?
}
struct SelectorListed: Codable {
    let requestId: String
    let entries: [NativeEntry]
    let nextName: String?
}
struct SnapshotChunk: Codable {
    let requestId: String
    let index: Int
    let base64: String
}
struct SnapshotComplete: Codable {
    let requestId: String
    let before: NativeIdentity
    let after: NativeIdentity
    let bytes: Int
    let sha256: String
}
enum PageRepresentation: String, Codable {
    case nativeText = "native-text", renderedImage = "rendered-image", ocrText = "ocr-text", verifiedBlank = "verified-blank"
}
struct PageCoverage: Codable {
    let page: Int
    let representation: PageRepresentation
}
struct DocumentCoverage: Codable {
    let totalPages: Int
    let pages: [PageCoverage]
}
enum ImageMIME: String, Codable { case jpeg = "image/jpeg", png = "image/png" }
struct HelperImage: Codable {
    let data: String
    let mimeType: ImageMIME
}
enum HelperContent: Codable {
    case text(String), image(HelperImage)
    private enum Keys: String, CodingKey { case type, text }
    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: Keys.self)
        switch try container.decode(String.self, forKey: .type) {
        case "text": self = .text(try container.decode(String.self, forKey: .text))
        case "image": self = .image(try HelperImage(from: decoder))
        default: throw HelperProtocolError.invalidShape
        }
    }
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: Keys.self)
        switch self {
        case .text(let text):
            try container.encode("text", forKey: .type)
            try container.encode(text, forKey: .text)
        case .image(let image):
            try container.encode("image", forKey: .type)
            try image.encode(to: encoder)
        }
    }
}
struct DocumentComplete: Codable {
    let requestId: String
    let originalSha256: String
    let representationSha256: String
    let coverage: DocumentCoverage
    let content: [HelperContent]
}
enum HelperFailureCode: String, Codable {
    case hostAccessDenied = "host_access_denied", fileChanged = "file_changed", invalidPDF = "invalid_pdf"
    case passwordRequired = "password_required", encodingRequired = "encoding_required"
    case unsupportedEncoding = "unsupported_encoding", ocrFailed = "ocr_failed", processingLimit = "processing_limit"
}
struct HelperFailure: Codable {
    let requestId: String
    let code: HelperFailureCode
}
enum HelperFrame: Codable {
    case listed(SelectorListed), chunk(SnapshotChunk), snapshotComplete(SnapshotComplete)
    case documentComplete(DocumentComplete), error(HelperFailure)
    var requestId: String {
        switch self {
        case .listed(let value): return value.requestId
        case .chunk(let value): return value.requestId
        case .snapshotComplete(let value): return value.requestId
        case .documentComplete(let value): return value.requestId
        case .error(let value): return value.requestId
        }
    }
    init(from decoder: Decoder) throws {
        let type = try decoder.container(keyedBy: Discriminator.self).decode(String.self, forKey: .type)
        switch type {
        case "selector.listed": self = .listed(try SelectorListed(from: decoder))
        case "chunk": self = .chunk(try SnapshotChunk(from: decoder))
        case "snapshot.complete": self = .snapshotComplete(try SnapshotComplete(from: decoder))
        case "document.complete": self = .documentComplete(try DocumentComplete(from: decoder))
        case "error": self = .error(try HelperFailure(from: decoder))
        default: throw HelperProtocolError.invalidOperation
        }
    }
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: Discriminator.self)
        switch self {
        case .listed(let value):
            try container.encode("selector.listed", forKey: .type); try value.encode(to: encoder)
        case .chunk(let value):
            try container.encode("chunk", forKey: .type); try value.encode(to: encoder)
        case .snapshotComplete(let value):
            try container.encode("snapshot.complete", forKey: .type); try value.encode(to: encoder)
        case .documentComplete(let value):
            try container.encode("document.complete", forKey: .type); try value.encode(to: encoder)
        case .error(let value):
            try container.encode("error", forKey: .type); try value.encode(to: encoder)
        }
    }
}

enum HelperCodec {
    static func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) == value.startIndex..<value.endIndex
    }
    static func base64(_ value: String, maximum: Int) throws -> Data {
        guard value.utf8.count <= ((maximum + 2) / 3) * 4,
              let decoded = Data(base64Encoded: value), !decoded.isEmpty, decoded.count <= maximum,
              decoded.base64EncodedString() == value else { throw HelperProtocolError.invalidBase64 }
        return decoded
    }
    private static func strict<T: Codable>(_ type: T.Type, data: Data) throws -> T {
        guard String(data: data, encoding: .utf8) != nil else { throw HelperProtocolError.invalidJSON }
        let decoded = try JSONDecoder().decode(type, from: data)
        // Foundation Codable ignores unknown keys. Compare JSON values (not spelling)
        // against its exact encoded shape, recursively, to reject extras and null optionals.
        guard let original = try JSONSerialization.jsonObject(with: data) as? NSDictionary,
              let normalized = try JSONSerialization.jsonObject(with: JSONEncoder().encode(decoded)) as? NSDictionary,
              original.isEqual(normalized) else { throw HelperProtocolError.invalidShape }
        return decoded
    }
    static func validate(_ request: HelperRequest) throws {
        guard matches(request.requestId, #"^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$"#) else {
            throw HelperProtocolError.invalidShape
        }
        switch request {
        case .selector(let value):
            guard value.version == 1, value.segments.count <= 256,
                  value.segments.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && !$0.contains("/") && !$0.contains("\0") }),
                  value.query.map({ $0.unicodeScalars.count <= 200 }) ?? true,
                  value.afterName.map({ !$0.isEmpty }) ?? true else { throw HelperProtocolError.invalidBounds }
            switch value.operation {
            case .list:
                guard value.showHidden != nil, value.expectedIdentity == nil else { throw HelperProtocolError.invalidShape }
            case .snapshot:
                guard let identity = value.expectedIdentity, value.showHidden == nil,
                      value.query == nil, value.afterName == nil else { throw HelperProtocolError.invalidShape }
                try identity.validate()
            }
        case .document(let value):
            guard value.version == 1,
                  value.options.firstPage.map({ (1...300).contains($0) }) ?? true,
                  value.options.pageLimit.map({ (1...2).contains($0) }) ?? true,
                  value.options.lineLimit.map({ (1...2000).contains($0) }) ?? true else { throw HelperProtocolError.invalidBounds }
            _ = try value.originalBytes()
        }
    }
    static func decodeRequest(_ data: Data, privilege: HelperPrivilege) throws -> HelperRequest {
        guard data.count <= HelperLimits.requestBytes else { throw HelperProtocolError.invalidBounds }
        let request = try strict(HelperRequest.self, data: data)
        switch (request, privilege) {
        case (.selector, .selector), (.document, .document): break
        default: throw HelperProtocolError.wrongPrivilege
        }
        try validate(request)
        return request
    }
    static func encodeRequest(_ request: HelperRequest) throws -> Data {
        try validate(request)
        let data = try JSONEncoder().encode(request)
        guard data.count <= HelperLimits.requestBytes else { throw HelperProtocolError.invalidBounds }
        return data
    }
    static func readRequest(from input: FileHandle, privilege: HelperPrivilege) throws -> HelperRequest {
        var data = Data()
        while let part = try input.read(upToCount: min(65_536, HelperLimits.requestBytes + 1 - data.count)), !part.isEmpty {
            data.append(part)
            guard data.count <= HelperLimits.requestBytes else { throw HelperProtocolError.invalidBounds }
        }
        return try decodeRequest(data, privilege: privilege)
    }
    static func decodeFrame(_ data: Data) throws -> HelperFrame {
        guard data.count <= HelperLimits.frameBytes else { throw HelperProtocolError.invalidBounds }
        let frame = try strict(HelperFrame.self, data: data)
        try validate(frame)
        return frame
    }
    static func encodeFrame(_ frame: HelperFrame) throws -> Data {
        try validate(frame)
        var data = try JSONEncoder().encode(frame)
        guard data.count <= HelperLimits.frameBytes else { throw HelperProtocolError.invalidBounds }
        data.append(10)
        return data
    }
    static func validate(_ frame: HelperFrame) throws {
        guard matches(frame.requestId, #"^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$"#) else {
            throw HelperProtocolError.invalidShape
        }
        switch frame {
        case .listed(let value):
            guard value.entries.count <= 50, value.nextName.map({ !$0.isEmpty }) ?? true else { throw HelperProtocolError.invalidBounds }
            for entry in value.entries {
                guard !entry.name.isEmpty, entry.reason.map({ !$0.isEmpty }) ?? true else { throw HelperProtocolError.invalidShape }
                try entry.identity?.validate()
            }
        case .chunk(let value):
            guard (0...HelperLimits.originalBytes).contains(value.index) else { throw HelperProtocolError.invalidBounds }
            _ = try base64(value.base64, maximum: HelperLimits.originalBytes)
        case .snapshotComplete(let value):
            try value.before.validate(); try value.after.validate()
            guard (1...HelperLimits.originalBytes).contains(value.bytes), matches(value.sha256, "^[0-9a-f]{64}$") else {
                throw HelperProtocolError.invalidBounds
            }
        case .documentComplete(let value):
            guard matches(value.originalSha256, "^[0-9a-f]{64}$"), matches(value.representationSha256, "^[0-9a-f]{64}$"),
                  (1...300).contains(value.coverage.totalPages), value.coverage.pages.count <= 300,
                  value.coverage.pages.allSatisfy({ (1...value.coverage.totalPages).contains($0.page) }),
                  value.content.count <= 2000 else { throw HelperProtocolError.invalidBounds }
            var textBytes = 0
            var images = 0
            for content in value.content {
                switch content {
                case .text(let text): textBytes += text.utf8.count
                case .image(let image):
                    images += 1
                    _ = try base64(image.data, maximum: HelperLimits.imageBytes)
                }
            }
            guard textBytes <= HelperLimits.textBytes, images <= 2 else { throw HelperProtocolError.invalidBounds }
        case .error: break
        }
    }
    static func readFrames(from input: FileHandle, request: HelperRequest, emit: (HelperFrame) throws -> Void) throws {
        var state = try HelperFrameState(request: request)
        var line = Data()
        var total = 0
        while let part = try input.read(upToCount: 65_536), !part.isEmpty {
            total += part.count
            guard total <= HelperLimits.streamBytes else { throw HelperProtocolError.invalidBounds }
            for byte in part {
                if byte == 10 {
                    let frame = try decodeFrame(line)
                    try state.accept(frame)
                    try emit(frame)
                    line.removeAll(keepingCapacity: true)
                } else {
                    guard line.count < HelperLimits.frameBytes else { throw HelperProtocolError.invalidBounds }
                    line.append(byte)
                }
            }
        }
        guard line.isEmpty else { throw HelperProtocolError.invalidJSON }
        try state.finish()
    }
}

struct HelperFrameState {
    private let request: HelperRequest
    private var terminal = false
    private var nextIndex = 0
    private var bytes = 0
    private var digest = SHA256()

    init(request: HelperRequest) throws {
        try HelperCodec.validate(request)
        self.request = request
    }
    mutating func accept(_ frame: HelperFrame) throws {
        guard !terminal || frame.requestId == request.requestId else { throw HelperProtocolError.terminalState }
        guard frame.requestId == request.requestId else { throw HelperProtocolError.requestMismatch }
        try HelperCodec.validate(frame)
        switch (request, frame) {
        case (_, .error): terminal = true
        case (.selector(let selection), .listed):
            guard selection.operation == .list else { throw HelperProtocolError.invalidSequence }
            terminal = true
        case (.selector(let selection), .chunk(let chunk)):
            guard selection.operation == .snapshot, chunk.index == nextIndex else { throw HelperProtocolError.invalidSequence }
            let data = try HelperCodec.base64(chunk.base64, maximum: HelperLimits.originalBytes)
            guard bytes + data.count <= HelperLimits.originalBytes else { throw HelperProtocolError.invalidBounds }
            bytes += data.count
            nextIndex += 1
            digest.update(data: data)
        case (.selector(let selection), .snapshotComplete(let value)):
            guard selection.operation == .snapshot, nextIndex > 0, bytes == value.bytes,
                  value.before == selection.expectedIdentity, value.after == value.before,
                  value.bytes == value.before.size,
                  value.sha256 == digest.finalize().map({ String(format: "%02x", $0) }).joined() else {
                throw HelperProtocolError.invalidSnapshot
            }
            terminal = true
        case (.document(let document), .documentComplete(let value)):
            let originalDigest = SHA256.hash(data: try document.originalBytes()).map({ String(format: "%02x", $0) }).joined()
            guard value.originalSha256 == originalDigest else { throw HelperProtocolError.invalidSnapshot }
            var lines = 0
            for content in value.content {
                if case .text(let text) = content, !text.isEmpty {
                    lines += text.utf8.filter({ $0 == 10 }).count + (text.hasSuffix("\n") ? 0 : 1)
                }
            }
            guard lines <= (document.options.lineLimit ?? 2000) else { throw HelperProtocolError.invalidBounds }
            if document.operation == .pages {
                let first = document.options.firstPage ?? 1
                let end = first + (document.options.pageLimit ?? 2)
                guard value.coverage.pages.allSatisfy({ (first..<end).contains($0.page) }) else {
                    throw HelperProtocolError.invalidBounds
                }
            }
            terminal = true
        default: throw HelperProtocolError.invalidSequence
        }
    }
    func finish() throws {
        guard terminal else { throw HelperProtocolError.missingTerminal }
    }
}

// Entrypoints select their privilege before reading stdin and pass writer.emit to
// HostSelector.handle(_:emit:) OR DocumentRead.handle(_:emit:), never a fallback.
// They must call finish() and require normal child exit before publishing success.
final class HelperFrameWriter {
    private var state: HelperFrameState
    private let output: FileHandle
    private var written = 0
    private var failed = false
    init(request: HelperRequest, output: FileHandle) throws {
        state = try HelperFrameState(request: request)
        self.output = output
    }
    func emit(_ frame: HelperFrame) throws {
        guard !failed else { throw HelperProtocolError.terminalState }
        do {
            var next = state
            try next.accept(frame)
            let data = try HelperCodec.encodeFrame(frame)
            guard written + data.count <= HelperLimits.streamBytes else { throw HelperProtocolError.invalidBounds }
            try output.write(contentsOf: data)
            state = next
            written += data.count
        } catch {
            failed = true
            throw error
        }
    }
    func finish() throws {
        guard !failed else { throw HelperProtocolError.terminalState }
        try state.finish()
    }
}

