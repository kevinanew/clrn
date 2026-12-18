/** 从既有入口的真实节点资料生成确切来源，不保存连接默认值。 */
import { metadataHosts } from './mitmproxy-metadata';
import { stagingUserOrigin } from '../cases/_shared/test-user';

/**
 * 校验运行输入的来源，错误信息不得包含私有地址。
 * @param value - 只包含协议、主机和可选端口的地址。
 */
function origin(value: string): string {
  try {
    const url = new URL(value);
    if (isOriginUrl(url)) return url.origin;
  } catch { /* 统一报告，不附带原始输入。 */ }
  throw new Error('laiwan_proxy 来源配置无效');
}

/**
 * 只接受无认证、路径及查询的 HTTPS 来源。
 * @param url - 已解析来源。
 */
function isOriginUrl(url: URL): boolean {
  return [url.protocol === 'https:', !url.username, !url.password, url.pathname === '/', !url.search, !url.hash].every(Boolean);
}

const sources = new Map<string, Promise<NodeJS.ProcessEnv>>();

/**
 * 只读请求真实 metadata，按返回的确切节点配置代理；不生成或修改 metadata 和健康响应。
 * @param environment - 本轮环境；离线回归通过明确主机列表与真实服务隔离。
 */
export async function mitmproxySources(environment: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  if (environment.MITMPROXY_API_HOSTS !== undefined) return environment;
  const base = sourceOrigin(environment);
  const key = JSON.stringify([base, environment.CLRN_RELEASE_WEB_ROOT]);
  const pending = pendingSources(key, base);
  try { return { ...environment, ...await pending }; } catch (error) {
    // 当前调用仍然失败且不重试；后续独立初始化不能永久复用已经失败的结果。
    removeFailedSources(key, pending);
    throw error;
  }
}

/**
 * 选择运行输入或既有 staging 入口。
 * @param environment - 当前环境。
 */
function sourceOrigin(environment: NodeJS.ProcessEnv): string {
  return origin(environment.VISUAL_API_BASE_URL || stagingUserOrigin);
}

/**
 * 共享同轮初始化；失败后由调用方清除，不自动重试。
 * @param key - 来源缓存键。
 * @param base - 已校验入口。
 */
function pendingSources(key: string, base: string): Promise<NodeJS.ProcessEnv> {
  let pending = sources.get(key);
  if (!pending) {
    pending = discoverSources(base);
    sources.set(key, pending);
  }
  return pending;
}

/**
 * 读取真实节点。
 * @param base - 已校验入口。
 */
async function discoverSources(base: string): Promise<NodeJS.ProcessEnv> {
  const hosts = await metadataHosts(base);
  return { MITMPROXY_API_HOSTS: JSON.stringify(hosts) };
}

/**
 * 只清除本次失败对应的缓存，不删除后续独立初始化。
 * @param key - 来源键。
 * @param pending - 本次共享请求。
 */
function removeFailedSources(key: string, pending: Promise<NodeJS.ProcessEnv>): void {
  if (sources.get(key) === pending) sources.delete(key);
}
