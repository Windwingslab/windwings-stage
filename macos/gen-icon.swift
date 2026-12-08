import AppKit
import CoreGraphics
import Foundation

guard CommandLine.arguments.count >= 2 else {
  fputs("Usage: swift gen-icon.swift <output.iconset>\n", stderr)
  exit(1)
}

let iconsetPath = CommandLine.arguments[1]
let fm = FileManager.default
try? fm.removeItem(atPath: iconsetPath)
try fm.createDirectory(atPath: iconsetPath, withIntermediateDirectories: true)

func renderIcon(pixelSize: Int) -> Data? {
  let w = pixelSize
  let h = pixelSize
  let colorSpace = CGColorSpaceCreateDeviceRGB()
  guard let ctx = CGContext(
    data: nil,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: 0,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else { return nil }

  let s = CGFloat(pixelSize)
  ctx.setAllowsAntialiasing(true)
  ctx.setShouldAntialias(true)
  ctx.interpolationQuality = .high

  // 1. macOS squircle inset (standard ~9.5% margin so Dock icon matches Apple HIG)
  let inset = s * 0.085
  let rect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
  let radius = rect.width * 0.225
  let squircle = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)

  ctx.saveGState()
  ctx.addPath(squircle)
  ctx.clip()

  // Deep obsidian vertical gradient (#16171a -> #080809)
  let bgColors = [
    CGColor(red: 0.09, green: 0.094, blue: 0.102, alpha: 1.0),
    CGColor(red: 0.032, green: 0.034, blue: 0.038, alpha: 1.0),
  ] as CFArray
  if let bgGrad = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(
      bgGrad,
      start: CGPoint(x: s * 0.5, y: rect.maxY),
      end: CGPoint(x: s * 0.5, y: rect.minY),
      options: []
    )
  }

  // Subtle radial ember aura behind emblem
  let auraColors = [
    CGColor(red: 1.0, green: 0.349, blue: 0.0, alpha: 0.28),
    CGColor(red: 1.0, green: 0.349, blue: 0.0, alpha: 0.0),
  ] as CFArray
  if let auraGrad = CGGradient(colorsSpace: colorSpace, colors: auraColors, locations: [0.0, 1.0]) {
    ctx.drawRadialGradient(
      auraGrad,
      startCenter: CGPoint(x: s * 0.5, y: s * 0.44),
      startRadius: 0,
      endCenter: CGPoint(x: s * 0.5, y: s * 0.44),
      endRadius: rect.width * 0.52,
      options: []
    )
  }

  // Subtle architectural horizontal grid lines (pro stage reference)
  ctx.setStrokeColor(CGColor(red: 1, green: 1, blue: 1, alpha: 0.04))
  ctx.setLineWidth(max(1.0, s * 0.0025))
  for i in 1...5 {
    let y = rect.minY + rect.height * (CGFloat(i) / 6.0)
    ctx.move(to: CGPoint(x: rect.minX, y: y))
    ctx.addLine(to: CGPoint(x: rect.maxX, y: y))
  }
  ctx.strokePath()

  // 2. Geometric Windwings Emblem (Dual Swept Kinetic Wings + Stage Core Diamond)
  let cx = s * 0.5
  let cy = s * 0.50

  // Left Wing (Titanium Silver)
  let leftWing = CGMutablePath()
  leftWing.move(to: CGPoint(x: cx - s * 0.035, y: cy - s * 0.145))
  leftWing.addLine(to: CGPoint(x: cx - s * 0.295, y: cy + s * 0.145))
  leftWing.addLine(to: CGPoint(x: cx - s * 0.175, y: cy + s * 0.175))
  leftWing.addLine(to: CGPoint(x: cx - s * 0.025, y: cy - s * 0.015))
  leftWing.closeSubpath()

  ctx.saveGState()
  ctx.addPath(leftWing)
  ctx.clip()
  let silverColors = [
    CGColor(red: 0.968, green: 0.973, blue: 0.973, alpha: 1.0),
    CGColor(red: 0.659, green: 0.733, blue: 0.839, alpha: 1.0),
  ] as CFArray
  if let silverGrad = CGGradient(colorsSpace: colorSpace, colors: silverColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(
      silverGrad,
      start: CGPoint(x: cx - s * 0.28, y: cy + s * 0.18),
      end: CGPoint(x: cx, y: cy - s * 0.15),
      options: []
    )
  }
  ctx.restoreGState()

  // Right Wing (Windwings Ember Orange #FF5900 -> #FF934F)
  let rightWing = CGMutablePath()
  rightWing.move(to: CGPoint(x: cx + s * 0.035, y: cy - s * 0.145))
  rightWing.addLine(to: CGPoint(x: cx + s * 0.295, y: cy + s * 0.145))
  rightWing.addLine(to: CGPoint(x: cx + s * 0.175, y: cy + s * 0.175))
  rightWing.addLine(to: CGPoint(x: cx + s * 0.025, y: cy - s * 0.015))
  rightWing.closeSubpath()

  ctx.saveGState()
  ctx.addPath(rightWing)
  ctx.clip()
  let emberColors = [
    CGColor(red: 1.0, green: 0.56, blue: 0.24, alpha: 1.0),
    CGColor(red: 1.0, green: 0.349, blue: 0.0, alpha: 1.0),
  ] as CFArray
  if let emberGrad = CGGradient(colorsSpace: colorSpace, colors: emberColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(
      emberGrad,
      start: CGPoint(x: cx + s * 0.28, y: cy + s * 0.18),
      end: CGPoint(x: cx, y: cy - s * 0.15),
      options: []
    )
  }
  ctx.restoreGState()

  // Center Stage Prism Diamond (Sharp Ember Accent)
  let diamond = CGMutablePath()
  diamond.move(to: CGPoint(x: cx, y: cy + s * 0.19))
  diamond.addLine(to: CGPoint(x: cx + s * 0.055, y: cy + s * 0.105))
  diamond.addLine(to: CGPoint(x: cx, y: cy + s * 0.02))
  diamond.addLine(to: CGPoint(x: cx - s * 0.055, y: cy + s * 0.105))
  diamond.closeSubpath()
  ctx.addPath(diamond)
  ctx.setFillColor(CGColor(red: 1.0, green: 0.349, blue: 0.0, alpha: 1.0))
  ctx.fillPath()

  // Bottom minimal orange precision bar
  let barW = rect.width * 0.26
  let barH = max(2.0, s * 0.014)
  let barRect = CGRect(x: cx - barW * 0.5, y: rect.minY + rect.height * 0.14, width: barW, height: barH)
  ctx.addPath(CGPath(roundedRect: barRect, cornerWidth: barH * 0.5, cornerHeight: barH * 0.5, transform: nil))
  ctx.setFillColor(CGColor(red: 1.0, green: 0.349, blue: 0.0, alpha: 0.92))
  ctx.fillPath()

  ctx.restoreGState()

  // 3. Crisp 1px Hairline Border (#2c3038)
  ctx.addPath(squircle)
  ctx.setStrokeColor(CGColor(red: 0.20, green: 0.22, blue: 0.26, alpha: 0.95))
  ctx.setLineWidth(max(1.0, s * 0.008))
  ctx.strokePath()

  guard let cgImg = ctx.makeImage() else { return nil }
  let rep = NSBitmapImageRep(cgImage: cgImg)
  return rep.representation(using: .png, properties: [:])
}

let specs: [(String, Int)] = [
  ("icon_16x16.png", 16),
  ("icon_16x16@2x.png", 32),
  ("icon_32x32.png", 32),
  ("icon_32x32@2x.png", 64),
  ("icon_128x128.png", 128),
  ("icon_128x128@2x.png", 256),
  ("icon_256x256.png", 256),
  ("icon_256x256@2x.png", 512),
  ("icon_512x512.png", 512),
  ("icon_512x512@2x.png", 1024),
]

for (filename, size) in specs {
  guard let png = renderIcon(pixelSize: size) else {
    fputs("Failed to render \(filename)\n", stderr)
    exit(1)
  }
  let outURL = URL(fileURLWithPath: iconsetPath).appendingPathComponent(filename)
  try png.write(to: outURL)
}

print("Generated iconset at \(iconsetPath)")
