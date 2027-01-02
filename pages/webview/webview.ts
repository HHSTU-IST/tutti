import { buildWebEntryUrl } from "../../services/runtime-config";

interface WebViewData {
  url: string;
}

interface WebViewPageInstance {
  handleError(): void;
}

Page<WebViewData, WebViewPageInstance>({
  data: {
    url: "",
  },

  onLoad(options: Record<string, string | undefined>) {
    const courseId = options && typeof options.course === "string" ? options.course : "";
    const url = buildWebEntryUrl(courseId);
    if (!url) {
      wx.showModal({
        title: "网页入口未配置",
        content:
          "请联系管理员在 services/runtime-config.ts 填写 webEntryUrl，并在小程序后台配置业务域名。",
        showCancel: false,
      });
      wx.navigateBack();
      return;
    }

    wx.setNavigationBarTitle({ title: "刷题助手 · 网页版" });
    this.setData({ url });
  },

  handleError() {
    wx.showModal({
      title: "网页加载失败",
      content: "请确认管理员已配置业务域名与校验文件，且网页服务可正常访问。",
      showCancel: false,
    });
  },
});
