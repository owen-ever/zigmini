import Foundation

// This codec probe does not execute selector or document handlers.
@main
struct ProtocolDriver {
    static func main() {
        do {
            let arguments = CommandLine.arguments
            switch arguments[1] {
            case "request":
                let privilege = try HelperPrivilege(argument: arguments[2])
                let request = try HelperCodec.readRequest(from: .standardInput, privilege: privilege)
                try FileHandle.standardOutput.write(contentsOf: HelperCodec.encodeRequest(request))
            case "frames":
                let request = try HelperCodec.decodeRequest(Data(arguments[2].utf8), privilege: .selector)
                try echoFrames(request)
            case "document-frames":
                let request = try HelperCodec.decodeRequest(Data(arguments[2].utf8), privilege: .document)
                try echoFrames(request)
            case "nanos":
                guard let seconds = Int64(arguments[2]), let nanos = Int(arguments[3]) else {
                    throw HelperProtocolError.invalidIdentity
                }
                let value = try NativeIdentity.nanoseconds(seconds: seconds, nanoseconds: nanos)
                try FileHandle.standardOutput.write(contentsOf: Data(value.utf8))
            case "text":
                let request = try HelperCodec.decodeRequest(Data(arguments[2].utf8), privilege: .document)
                guard case .document(let document) = request else { throw HelperProtocolError.wrongPrivilege }
                // Fixture-only transport of already prepared text, not a parser or production input API.
                var input = Data()
                while let part = try FileHandle.standardInput.read(upToCount: 65_536), !part.isEmpty {
                    input.append(part)
                    guard input.count <= HelperLimits.preparedTextBytes * 6 + 65_536 else { throw HelperProtocolError.invalidBounds }
                }
                let pages = try JSONDecoder().decode([PreparedTextPage].self, from: input)
                let prepared = try PreparedDocumentText(pages: pages)
                let writer = try HelperFrameWriter(request: request, output: .standardOutput)
                try writer.emit(prepared.frame(for: document))
                try writer.finish()
            default:
                throw HelperProtocolError.invalidOperation
            }
        } catch {
            let code = (error as? HelperProtocolError)?.rawValue ?? "invalid_json"
            // Diagnostics are deliberately non-wire: no invented helperFrame error code.
            FileHandle.standardError.write(Data((code + "\n").utf8))
            exit(1)
        }
    }

    static func echoFrames(_ request: HelperRequest) throws {
        let output = try HelperFrameWriter(request: request, output: .standardOutput)
        try HelperCodec.readFrames(from: .standardInput, request: request) { frame in
            try output.emit(frame)
        }
        try output.finish()
    }
}
