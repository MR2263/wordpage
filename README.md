# 词页 · 单词抽背助手

[打开手机网页版](https://mr2263.github.io/wordpage/)

安卓手机可[下载离线 APK](https://github.com/MR2263/wordpage/releases/latest/download/wordpage-android.apk)。首次识别即可在断网状态运行。[安装与构建说明](android/README.md)

- **拍照**。拍完一张可以继续拍，全部拍完点「开始抽背」。
- **选择照片**。一次从相册选多张，识别后直接抽背。
- **错词库**。点「没记住」收录，之后可以单独抽背。再次记住后自动移出。

识别在浏览器里完成，照片不会上传。词库保存在当前浏览器。首次识别会下载约 9.6 MB 的组件，页面会显示下载进度和识别阶段。完成一次识别且浏览器保留缓存后，可以断网继续使用。遇到读不出词义的书页，会自动增强对比度再试一次。小字、阴影和跨行内容仍可能影响识别准确度。

## 添加到手机主屏幕

- **iPhone** 用 Safari 打开网页，点分享，再选「添加到主屏幕」。
- **Android** 用 Chrome 打开网页，从菜单选择「安装应用」或「添加到主屏幕」。

适用近期版本的 Safari 和 Chrome。若浏览器限制后台识别，网页会尝试兼容模式。若提示内核不支持 WebAssembly SIMD，请复制链接到系统的 Chrome、Edge 或 Safari 打开。HEIC 能否导入取决于浏览器的解码支持，必要时可改用 JPG。

## 自行托管

需要 Node.js 22.12 或更新版本。在项目目录运行：

```sh
npm ci
npm run build
npm run preview
```

本地打开 <http://localhost:8765>。部署时把 `dist/` 上传到静态网站，包括其中的 `ocr/` 目录。用 HTTPS 提供网站，手机浏览器才能启用离线缓存。Fork 到 GitHub 后，可以在 **Settings → Pages → Source** 选择 **GitHub Actions**，然后运行 **Publish GitHub Pages**。

## 许可

项目代码使用 [MIT](LICENSE)。随附的 PP-OCRv6 Tiny 模型依据 [Apache-2.0](licenses/paddleocr-Apache-2.0.txt) 分发。其他第三方材料见 [声明](THIRD-PARTY-NOTICES.md)。
