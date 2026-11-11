import Foundation
import Darwin

// Selector-only executable. DocumentRead and PDFKit/Vision are not linked here.
signal(SIGPIPE, SIG_IGN)
do {
    let request = try HelperCodec.readRequest(from: .standardInput, privilege: .selector)
    guard case .selector(let selector) = request else { throw HelperProtocolError.wrongPrivilege }
    let writer = try HelperFrameWriter(request: request, output: .standardOutput)
    do {
        try HostSelector.handle(selector, emit: writer.emit)
        try writer.finish()
    } catch let failure as SelectorFailure {
        try writer.emit(.error(HelperFailure(requestId: selector.requestId, code: failure.code)))
        try writer.finish()
        exit(1)
    }
} catch {
    // Never print private paths, OS error text, or input on protocol failure.
    try? FileHandle.standardError.write(contentsOf: Data("selector_failed\n".utf8))
    exit(1)
}
