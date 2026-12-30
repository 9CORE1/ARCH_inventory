// 배포 주소의 QR코드를 만든다. 주소가 바뀌면 다시 실행한다: swift docs/guide/qr.swift <주소> docs/guide/img
import CoreImage
import Foundation

let url = CommandLine.arguments[1], folder = CommandLine.arguments[2]
// 가운데를 아이콘이 가리므로 오류 복원 수준은 가장 높은 H로 한다.
let filter = CIFilter(name: "CIQRCodeGenerator", parameters: ["inputMessage": Data(url.utf8), "inputCorrectionLevel": "H"])!
let image = filter.outputImage!, side = Int(image.extent.width)
var pixels = [UInt8](repeating: 0, count: side * side * 4)
CIContext().render(image, toBitmap: &pixels, rowBytes: side * 4, bounds: image.extent, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
let isDark = { (x: Int, y: Int) in pixels[(y * side + x) * 4] < 128 }
let margin = (0..<side).first { i in (0..<side).contains { isDark($0, i) } }!
let count = side - margin * 2, hole = 7, from = (count - hole) / 2
let inEye = { (x: Int, y: Int) in (x < 7 && y < 7) || (x >= count - 7 && y < 7) || (x < 7 && y >= count - 7) }
let inHole = { (x: Int, y: Int) in x >= from && x < from + hole && y >= from && y < from + hole }
let dots = (0..<count).flatMap { y in (0..<count).filter { isDark($0 + margin, y + margin) && !inEye($0, y) && !inHole($0, y) }.map { "<circle cx=\"\($0).5\" cy=\"\(y).5\" r=\".47\"/>" } }
let eyes = [(0, 0), (count - 7, 0), (0, count - 7)].map { x, y in
  "<rect x=\"\(x).5\" y=\"\(y).5\" width=\"6\" height=\"6\" rx=\"1.6\" fill=\"none\" stroke=\"#000\"/><rect x=\"\(x + 2)\" y=\"\(y + 2)\" width=\"3\" height=\"3\" rx=\".8\"/>"
}
let icon = try! Data(contentsOf: URL(fileURLWithPath: folder + "/qr-icon.png")).base64EncodedString()
let svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 \(count) \(count)\">\(dots.joined())\(eyes.joined())<image href=\"data:image/png;base64,\(icon)\" x=\"\(from + 1)\" y=\"\(from + 1)\" width=\"\(hole - 2)\" height=\"\(hole - 2)\"/></svg>"
try! svg.write(toFile: folder + "/qr.svg", atomically: true, encoding: .utf8)
print("\(count)칸 QR: \(url)")
