import { RUNTIME_CONFIG } from "./runtime-config";

export type AgentKind = string;
export type AgentAccessMap = Record<AgentKind, boolean>;

interface LoginResponse {
  openId?: string;
  wechatOpenId?: string;
  agents?: Partial<AgentAccessMap>;
}

export interface UserSession {
  agent: AgentKind;
  agents: AgentAccessMap;
  wechatOpenId: string;
}

const LOCAL_TEST_OPEN_ID_STORAGE_KEY = "local_wechat_test_openid";
const LAST_USER_SESSION_STORAGE_KEY = "last_user_session";
const LOCAL_TEST_OPEN_ID_PREFIX = "test-openid-";
// This file only supplies the agent key list; runtime defaults still start as false.
const DEFAULT_AGENT_ACCESS = require("../data/access") as AgentAccessMap;

let lastLoginFailure = "";

export function getDefaultAgentAccess(): AgentAccessMap {
  return Object.keys(DEFAULT_AGENT_ACCESS).reduce<AgentAccessMap>((result, key) => {
    result[key] = false;
    return result;
  }, {});
}

export function resolveUserSession(availableAgents?: AgentKind[]): Promise<UserSession | null> {
  // 开发配置：本地测试授权（生产配置里这个开关恒为 false，线上走不到这一支）。
  if (RUNTIME_CONFIG.enableLocalWechatTestLogin) {
    return loginWithWechat()
      .then((code) => createLocalTestSession(code))
      .catch(() => createLocalTestSession(""))
      .then((session) => finalizeSession(session, availableAgents));
  }

  // 生产：login 云函数用 getWXContext() 拿 openid，再按 user_profiles.agents 判定开通情况。
  return requestLoginSession()
    .then((session) => finalizeSession(session, availableAgents))
    .catch(() => getCachedSession(availableAgents));
}

/** 最近一次登录云函数失败的原因：首页拿它给出比「未读取到可用授权」更有用的提示。 */
export function getLastLoginFailure(): string {
  return lastLoginFailure;
}

// 只读取本地缓存会话，供首页 onLoad 恢复已登录状态，不触发 wx.login。
export function restoreUserSession(availableAgents?: AgentKind[]): UserSession | null {
  return getCachedSession(availableAgents);
}

/**
 * 退出登录：清掉本机缓存的会话与本地测试 openid，并抹掉上一次的失败原因。
 * 退出后首页回到未登录态，需要重新走一次微信登录才能拿到最新授权。
 */
export function clearUserSession(): void {
  lastLoginFailure = "";

  try {
    wx.removeStorageSync(LAST_USER_SESSION_STORAGE_KEY);
    wx.removeStorageSync(LOCAL_TEST_OPEN_ID_STORAGE_KEY);
  } catch {
    // Storage is best-effort; 界面照样回未登录态。
  }
}

function loginWithWechat(): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.login({
      success(result) {
        if (result.code) {
          resolve(result.code);
          return;
        }

        reject(new Error(result.errMsg || "微信登录失败"));
      },
      fail(error) {
        reject(new Error(error.errMsg || "微信登录失败"));
      },
    });
  });
}

function requestLoginSession(): Promise<Omit<UserSession, "agent">> {
  return new Promise((resolve) => {
    wx.cloud.callFunction({
      name: RUNTIME_CONFIG.loginFunctionName,
      success(response) {
        lastLoginFailure = "";
        const data = (response && response.result ? response.result : {}) as LoginResponse;
        resolve({
          agents: mergeAgentAccess(data.agents),
          wechatOpenId: data.openId || data.wechatOpenId || "",
        });
      },
      fail() {
        // 云函数没部署 / 云环境没初始化：退回本地缓存的会话，别把已登录的学员踢下线。
        lastLoginFailure = `登录云函数（${RUNTIME_CONFIG.loginFunctionName}）调用失败：确认云开发里已上传 cloudfunctions/login`;
        const cached = getCachedSession();
        resolve(
          cached
            ? { agents: cached.agents, wechatOpenId: cached.wechatOpenId }
            : { agents: getDefaultAgentAccess(), wechatOpenId: "" },
        );
      },
    });
  });
}

function createLocalTestSession(code: string): Promise<Omit<UserSession, "agent">> {
  return Promise.resolve({
    agents: getLocalTestAgentAccess(),
    wechatOpenId: getLocalTestOpenId(code),
  });
}

function finalizeSession(
  session: Omit<UserSession, "agent">,
  availableAgents?: AgentKind[],
): UserSession | null {
  const agent = pickPurchasedAgent(session.agents, availableAgents);
  if (!agent || !session.wechatOpenId) return null;

  const userSession = {
    agent,
    agents: session.agents,
    wechatOpenId: session.wechatOpenId,
  };
  cacheSession(userSession);
  return userSession;
}

function cacheSession(session: UserSession): void {
  try {
    wx.setStorageSync(LAST_USER_SESSION_STORAGE_KEY, session);
  } catch {
    // Storage is best-effort; login should still succeed without it.
  }
}

function getCachedSession(availableAgents?: AgentKind[]): UserSession | null {
  try {
    const stored = wx.getStorageSync(LAST_USER_SESSION_STORAGE_KEY) as
      | Partial<UserSession>
      | undefined;
    if (!stored || !stored.wechatOpenId || !stored.agents) return null;

    const agent = pickPurchasedAgent(stored.agents, availableAgents);
    return agent ? { agent, agents: stored.agents, wechatOpenId: stored.wechatOpenId } : null;
  } catch {
    return null;
  }
}

function getLocalTestAgentAccess(): AgentAccessMap {
  return Object.keys(DEFAULT_AGENT_ACCESS).reduce<AgentAccessMap>((result, key) => {
    result[key] = DEFAULT_AGENT_ACCESS[key] === true;
    return result;
  }, {});
}

function getLocalTestOpenId(code: string): string {
  try {
    const stored = wx.getStorageSync(LOCAL_TEST_OPEN_ID_STORAGE_KEY);
    if (typeof stored === "string" && stored) return stored;

    const suffix = code.replace(/[^0-9a-z]/gi, "").slice(-16) || `${Date.now()}`;
    const openId = `${LOCAL_TEST_OPEN_ID_PREFIX}${suffix}`;
    wx.setStorageSync(LOCAL_TEST_OPEN_ID_STORAGE_KEY, openId);
    return openId;
  } catch {
    return `${LOCAL_TEST_OPEN_ID_PREFIX}${Date.now()}`;
  }
}

function mergeAgentAccess(purchasedAccess?: Partial<AgentAccessMap>): AgentAccessMap {
  const access = getDefaultAgentAccess();
  if (!purchasedAccess) return access;

  Object.keys(purchasedAccess).forEach((key) => {
    access[key] = purchasedAccess[key] === true;
  });

  return access;
}

function pickPurchasedAgent(
  access: AgentAccessMap,
  availableAgents: AgentKind[] = Object.keys(access),
): AgentKind | null {
  return availableAgents.find((agent) => access[agent] === true) || null;
}
