// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "MacAudioCapture",
    platforms: [.macOS(.v13)],
    targets: [
        .executableTarget(
            name: "MacAudioCapture",
            path: ".",
            sources: ["MacAudioCapture.swift"]
        )
    ]
)
