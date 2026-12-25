# Neon Harbour iOS wrapper

This project includes a Capacitor iOS wrapper for the existing Vite game. The
native project uses bundle identifier `com.neonharbour.racing`, app name
`Neon Harbour`, and the generated `dist` directory as its web content.

## Prerequisites

- macOS with Xcode and the Xcode Command Line Tools (`xcodebuild`).
- Node.js and npm.
- Capacitor 9 resolves `@capacitor/ios` through Swift Package Manager; this
  generated wrapper does not require a CocoaPods installation step.

## Install and sync

From the project root:

```sh
npm install
npm run ios:sync
```

`ios:sync` runs the normal TypeScript/Vite production build and then copies the
web assets into the Capacitor iOS project. After changing game source or web
assets, run this command again; do not edit generated files under
`ios/App/App/public`.

To open the generated project in Xcode for signing, device deployment, or
archiving:

```sh
npm run ios:open
```

The Xcode project is `ios/App/App.xcodeproj`. Select a development team and a
physical device or simulator there when preparing a signed app.

## Command-line simulator build

On a Mac with Xcode installed, the wrapper can also compile the Release scheme
for the iOS Simulator without opening Xcode:

```sh
npm run ios:build
# or
./scripts/build-ios.sh
```

The script builds the web app, syncs Capacitor, and runs `xcodebuild` with
code signing disabled for a generic iOS Simulator destination. Optional
environment variables are `IOS_SCHEME` (default `App`),
`IOS_DESTINATION` (default `generic/platform=iOS Simulator`), and
`DERIVED_DATA_PATH` (default a directory under the system temporary directory).

This command-line path is intended as a simulator compile check. Use Xcode for
device signing, App Store Connect submission, and archive workflows.
