// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "CapacitorNativeChrome",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "CapacitorNativeChrome", targets: ["NativeChromePlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "6.0.0")
    ],
    targets: [
        .target(
            name: "NativeChromePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/NativeChromePlugin"
        )
    ]
)
