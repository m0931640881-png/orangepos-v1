# Xprinter Android SDK binary

`printer-lib-3.5.8.aar` is the Android library copied from Xprinter's official Android SDK 3.5.8 package. Official download catalog: <https://www.xprintertech.com/sdk.html>. The official Chinese download listing is <https://www.xprinter.net/companyfile/2.html>.

The application bridge uses the official `POSConnect`/`IDeviceConnection` connection API and synchronous `sendSync(byte[])` to deliver the existing ESC/POS or TSPL bytes. It does not replace or reinterpret the POS-side command/encoding builders. The AAR includes `armeabi-v7a` and `arm64-v8a` native libraries used by the SDK's serial implementation.

Before replacing this AAR, verify the upstream version and re-check connection parameters against the corresponding official port manual. The SDK supports product families in its download description; it does not individually certify every printer SKU or third-party rebrand. Physical printing remains unverified until tested with the actual printer.
