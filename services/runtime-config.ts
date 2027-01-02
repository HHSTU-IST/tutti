export interface RuntimeConfig {
  /** 登录云函数名：生产用 wx.cloud.callFunction 取 openid，不需要自建后台，也不需要备案域名。 */
  loginFunctionName: string;
  enableLocalWechatTestLogin: boolean;
  enableCloudDatabase: boolean;
  /** 微信云开发环境 ID；留空走默认环境，多环境部署时填入以免连错云数据库。 */
  cloudEnv: string;
  /**
   * 网页版入口地址（web-view 的 src）。
   * 必须是已在小程序管理后台配置为「业务域名」的 HTTPS 域名，并在域名根目录放置微信校验文件；
   * 留空时首页可登录与展示授权，但点课程会提示「网页入口未配置」。
   */
  webEntryUrl: string;
}

const DEVELOPMENT_RUNTIME_CONFIG: RuntimeConfig = {
  loginFunctionName: "login",
  enableLocalWechatTestLogin: true,
  enableCloudDatabase: false,
  cloudEnv: "",
  webEntryUrl: "",
};

const PRODUCTION_RUNTIME_CONFIG: RuntimeConfig = {
  // 登录与开通都走云开发：cloudfunctions/login 用 getWXContext() 取 openid，
  // 再按 user_profiles 里该用户的 agents 返回开通情况（管理员在云开发控制台把对应课程置 true）。
  loginFunctionName: "login",
  enableLocalWechatTestLogin: false,
  enableCloudDatabase: true,
  // 多环境时填入云开发环境 ID；留空走默认环境。
  cloudEnv: "",
  // 发布前填自有已备案 HTTPS 域名；小程序 web-view 会校验它与业务域名一致。
  webEntryUrl: "",
};

function resolveEnvVersion(): string {
  try {
    return wx.getAccountInfoSync().miniProgram.envVersion;
  } catch {
    // Account info unavailable (e.g. unit tests); treat as non-production.
    return "";
  }
}

const ENV_VERSION = resolveEnvVersion();

/** 当前是否运行在生产配置（release / trial）。 */
export const IS_PRODUCTION_RUNTIME = ENV_VERSION === "release" || ENV_VERSION === "trial";

export const RUNTIME_CONFIG = IS_PRODUCTION_RUNTIME
  ? PRODUCTION_RUNTIME_CONFIG
  : DEVELOPMENT_RUNTIME_CONFIG;

/**
 * 拼接 web-view 要加载的网页地址：保留入口里已有的 query（例如分享码），
 * 再追加网页端认识的 view/course 参数，让学员点课程后直接落到该课程的专题页。
 */
export function buildWebEntryUrl(courseId?: string): string {
  const base = String(RUNTIME_CONFIG.webEntryUrl || "").trim();
  if (!base) return "";

  const hashAt = base.indexOf("#");
  const hash = hashAt >= 0 ? base.slice(hashAt) : "";
  const head = hashAt >= 0 ? base.slice(0, hashAt) : base;
  const extra = new URLSearchParams();
  if (courseId) {
    extra.set("view", "topics");
    extra.set("course", courseId);
  }
  const query = extra.toString();
  if (!query) return base;

  return `${head}${head.includes("?") ? "&" : "?"}${query}${hash}`;
}

/**
 * 生产配置缺失必需项时返回缺失项清单，供启动时告警（开发环境始终返回空数组）。
 * 这三项任一不对，线上都拿不到会话：云函数与云数据库都要靠 enableCloudDatabase 初始化，
 * 本地测试授权开着则等于绕过付费。webEntryUrl 另走发布前提示，不进这里。
 */
export function findMissingProductionConfig(): string[] {
  if (!IS_PRODUCTION_RUNTIME) return [];

  const missing: string[] = [];
  if (!RUNTIME_CONFIG.loginFunctionName) {
    missing.push("loginFunctionName（登录云函数名，必须填写）");
  }
  if (!RUNTIME_CONFIG.enableCloudDatabase) {
    missing.push("enableCloudDatabase（云函数与云数据库都靠它初始化，生产必须为 true）");
  }
  if (RUNTIME_CONFIG.enableLocalWechatTestLogin) {
    missing.push("enableLocalWechatTestLogin（生产必须为 false，否则等于绕过付费）");
  }
  return missing;
}

/** 真机上看不到 console，配置缺失时界面也得说清楚，文案只在这一处定义。 */
export const MISSING_CONFIG_MESSAGE = "生产配置缺失，请联系管理员（详见开发者工具日志）。";

export function hasMissingProductionConfig(): boolean {
  return findMissingProductionConfig().length > 0;
}

/**
 * 生产配置的「建议项」：不影响能否跑通，但漏了容易在真机上踩坑。
 * cloudEnv 留空会连上默认云环境；webEntryUrl 留空会让学员点了已开通课程也进不去网页版。
 */
export function findProductionConfigHints(): string[] {
  if (!IS_PRODUCTION_RUNTIME) return [];

  const hints: string[] = [];
  if (!RUNTIME_CONFIG.cloudEnv) {
    hints.push("cloudEnv（留空会连默认云环境，多环境部署请填环境 ID）");
  }
  if (!RUNTIME_CONFIG.webEntryUrl) {
    hints.push("webEntryUrl（web-view 入口，发布前填已备案 HTTPS 域名并配置业务域名）");
  }
  return hints;
}
