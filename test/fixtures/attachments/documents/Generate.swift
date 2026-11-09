import Foundation
import PDFKit
import CoreGraphics
import CoreText

// Synthetic, nonprivate corpus. Generated PDFs are artifacts; each actual input is hashed by tests.
@main struct GenerateDocuments {
    static func draw(_ text: String, in context: CGContext, at y: CGFloat = 170) {
        let font = CTFontCreateWithName("AppleSDGothicNeo-Regular" as CFString, 48, nil)
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)
        ]))
        context.textPosition = CGPoint(x: 45, y: y)
        CTLineDraw(line, context)
    }
    static func pdf(_ kinds: [String], width: CGFloat = 1200, height: CGFloat = 400) throws -> Data {
        let data = NSMutableData()
        guard let consumer = CGDataConsumer(data: data) else { throw CocoaError(.fileWriteUnknown) }
        var box = CGRect(x: 0, y: 0, width: width, height: height)
        guard let output = CGContext(consumer: consumer, mediaBox: &box, nil) else { throw CocoaError(.fileWriteUnknown) }
        for kind in kinds {
            output.beginPDFPage(nil)
            if kind == "text" { draw("NATIVE ORCHID 742", in: output) }
            if kind == "scan" || kind == "mixed" {
                guard let bitmap = CGContext(data: nil, width: 1200, height: 400, bitsPerComponent: 8,
                    bytesPerRow: 4800, space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { throw CocoaError(.fileWriteUnknown) }
                bitmap.setFillColor(CGColor(gray: 1, alpha: 1)); bitmap.fill(box)
                draw("BLUE ORCHID SEVEN", in: bitmap, at: 190)
                draw("파란 하늘 문서 확인", in: bitmap, at: 100)
                guard let image = bitmap.makeImage() else { throw CocoaError(.fileWriteUnknown) }
                output.draw(image, in: box)
                if kind == "mixed" { draw("NATIVE HEADER 829", in: output, at: 320) }
            }
            output.endPDFPage()
        }
        output.closePDF()
        return data as Data
    }
    // Enough selectable text across exactly 300 pages to exceed the 20MiB prepared-text ceiling.
    static func hugeText() throws -> Data {
        let data = NSMutableData()
        guard let consumer = CGDataConsumer(data: data) else { throw CocoaError(.fileWriteUnknown) }
        var box = CGRect(x: 0, y: 0, width: 7200, height: 1000)
        guard let output = CGContext(consumer: consumer, mediaBox: &box, nil) else { throw CocoaError(.fileWriteUnknown) }
        let font = CTFontCreateWithName("Helvetica" as CFString, 6, nil)
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: String(repeating: "a", count: 1000), attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)
        ]))
        for _ in 0..<300 {
            output.beginPDFPage(nil)
            for row in 0..<75 {
                output.textPosition = CGPoint(x: 20, y: CGFloat(row) * 10 + 20)
                CTLineDraw(line, output)
            }
            output.endPDFPage()
        }
        output.closePDF()
        return data as Data
    }
    // One page small enough to rasterize for OCR, with more text than one 48 KiB response.
    static func denseText() throws -> Data {
        let data = NSMutableData()
        guard let consumer = CGDataConsumer(data: data) else { throw CocoaError(.fileWriteUnknown) }
        var box = CGRect(x: 0, y: 0, width: 800, height: 800)
        guard let output = CGContext(consumer: consumer, mediaBox: &box, nil) else { throw CocoaError(.fileWriteUnknown) }
        let font = CTFontCreateWithName("Helvetica" as CFString, 1, nil)
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: String(repeating: "a", count: 1000), attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)
        ]))
        output.beginPDFPage(nil)
        for row in 0..<75 {
            output.textPosition = CGPoint(x: 20, y: CGFloat(row) * 10 + 20)
            CTLineDraw(line, output)
        }
        output.endPDFPage()
        output.closePDF()
        return data as Data
    }
    // Incompressible page: the rendered JPEG cannot be made small by its content.
    static func noise() throws -> Data {
        let side = 1568
        let data = NSMutableData()
        guard let consumer = CGDataConsumer(data: data) else { throw CocoaError(.fileWriteUnknown) }
        var box = CGRect(x: 0, y: 0, width: side, height: side)
        guard let output = CGContext(consumer: consumer, mediaBox: &box, nil),
              let bitmap = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue),
              let pixels = bitmap.data else { throw CocoaError(.fileWriteUnknown) }
        var state: UInt32 = 0x2f6e2b1
        for offset in 0..<(side * side * 4) {
            state = state &* 1664525 &+ 1013904223
            pixels.storeBytes(of: UInt8(truncatingIfNeeded: state >> 24), toByteOffset: offset, as: UInt8.self)
        }
        guard let image = bitmap.makeImage() else { throw CocoaError(.fileWriteUnknown) }
        output.beginPDFPage(nil); output.draw(image, in: box); output.endPDFPage(); output.closePDF()
        return data as Data
    }
    static func main() throws {
        guard CommandLine.arguments.count == 2 else { throw CocoaError(.fileWriteUnknown) }
        let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        try hugeText().write(to: root.appendingPathComponent("hugetext.pdf"))
        try denseText().write(to: root.appendingPathComponent("dense.pdf"))
        try noise().write(to: root.appendingPathComponent("noise.pdf"))
        try pdf(["text"], width: 2400, height: 800).write(to: root.appendingPathComponent("large.pdf"))
        for (name, kinds) in [
            ("text", ["text"]), ("scan", ["scan"]), ("mixed", ["mixed"]),
            ("blank", ["blank"]), ("all", ["text", "scan", "mixed", "blank"]),
            ("limit300", Array(repeating: "blank", count: 300)),
            ("limit301", Array(repeating: "blank", count: 301))
        ] {
            try pdf(kinds).write(to: root.appendingPathComponent(name + ".pdf"))
        }
        guard let rotated = PDFDocument(data: try pdf(["scan"])), let page = rotated.page(at: 0),
              let locked = PDFDocument(data: try pdf(["text"])) else { throw CocoaError(.fileWriteUnknown) }
        page.rotation = 90
        guard rotated.write(to: root.appendingPathComponent("rotated.pdf")),
              locked.write(to: root.appendingPathComponent("locked.pdf"), withOptions: [
                .ownerPasswordOption: "synthetic-owner-only", .userPasswordOption: "synthetic-locked"
              ]) else { throw CocoaError(.fileWriteUnknown) }
        try Data("%PDF-1.7\nbroken".utf8).write(to: root.appendingPathComponent("corrupt.pdf"))
        print("FIXTURES_GENERATED")
    }
}
