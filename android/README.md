# 词页 Android 离线版

[下载 wordpage-android.apk](https://github.com/MR2263/wordpage/releases/latest/download/wordpage-android.apk)。用安卓手机打开安装包。如果系统询问是否允许此来源安装应用，按系统提示继续。

安装后可以拍摄多页书本，或从系统相册一次选多张照片。识别完成后随机抽背。错词保存在 App 内，可以单独复习。

APK 内置 Google ML Kit 中文文字识别模型。首次运行即可离线识别，照片由手机处理。App 使用系统相机和照片选择器，Android 7.0 及以上可以安装。网页和 APK 的错词库分别保存在各自的应用里。

## 构建

准备 Node.js 22.12 或以上、JDK 17 或以上、Gradle 9.1，以及 Android SDK Platform 35。配置 `ANDROID_HOME`，或在 `android/local.properties` 中设置 `sdk.dir`。

在项目根目录运行：

```sh
npm ci
gradle -p android assembleDebug
```

开发包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。签名版使用 `assembleRelease`，环境变量 `WORDPAGE_KEYSTORE` 指向签名密钥文件，`WORDPAGE_KEYSTORE_PASSWORD` 提供密码，别名为 `wordpage`。升级安装需要使用同一签名密钥。

App 代码使用 MIT 许可证。APK 内随附的 [Google ML Kit](https://developers.google.com/ml-kit/terms) 和 AndroidX 组件按各自条款分发。
