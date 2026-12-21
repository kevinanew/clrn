/** 游戏测试代理及脱敏诊断历史访问入口。 */
import { test as base, expect as playwrightExpect, type BrowserContextOptions } from '../../src/support/diagnosticTest';
import path from 'node:path';
import { type Mitmproxy, type ProxyStatus } from '../../../e2e/helpers/mitmproxy-client';
import { withMitmproxy } from '../../../e2e/helpers/mitmproxy-session';

/** 封装德州专用代理的牌局回放、大厅及面板响应控制。 */
export class TexasProxy {
  /**
   * 绑定本轮代理连接及认证配置。
   * @param proxy - 本轮独占的代理控制对象。
   */
  constructor(private readonly proxy: Mitmproxy) {}
  /** 读取共用场景控制客户端。 */
  get network(): Mitmproxy { return this.proxy; }
  /** 读取当前专用代理的本机访问地址。 */
  get server(): string { return this.proxy.server; }
  /** 读取本任务代理的脱敏网络历史。 */
  diagnostics(): Promise<{ events: unknown[]; dropped: number }> {
    return this.proxy.command('diagnostics', undefined, 2000);
  }
  /** 读取当前代理场景、拦截统计及回放状态。 */
  status(): Promise<ProxyStatus & { replayedMessages: number }> {
    return this.proxy.command('status');
  }
  /**
   * 向当前德州房间推送固定回放消息。
   * @param roomId - 接收回放消息的房间 ID。
   * @param scene - Python 中登记的具名回放场景。
   */
  replayTexas(roomId: string, scene: { scene: string; parameters?: Record<string, string> }): Promise<ProxyStatus> {
    return this.proxy.command('texas/replay', { roomId, scene });
  }
  /** 切换到固定的德州大厅数据场景。 */
  configureHallView(): Promise<ProxyStatus> {
    return this.proxy.command('texas/view', { mode: 'hall' });
  }
  /**
   * 为需要观察建房响应的视觉场景设置房间展示模式。
   * @param pageLabel - 当前视觉页面的场景标识。
   */
  async configureScenarioRoomView(pageLabel: string): Promise<void> {
    const modes: Partial<Record<string, 'hall' | 'guest' | 'gameplay' | 'panels'>> = {
      signed_in_texas_hall: 'hall',
      signed_in_texas_hall_variants: 'hall',
      signed_in_texas_table_states: 'guest',
      signed_in_texas_game: 'gameplay',
      signed_in_texas_panels: 'panels',
    };
    const mode = modes[pageLabel];
    if (mode) await this.proxy.command('texas/view', { mode });
  }
  /**
   * 设置德州申请列表、RPC 错误响应或暂缓虚拟下注响应。
   * @param options - applications 指定申请列表状态，rpcError 指定要模拟的 RPC 错误，holdPredictionResponse 暂缓虚拟下注成功响应。
   */
  configureUI(options: { applications?: 'pending' | 'resolved' | 'more'; rpcError?: 'retry' | 'balance' | 'auth' | null; holdPredictionResponse?: boolean }): Promise<ProxyStatus> {
    return this.proxy.command('texas/ui', options);
  }
  /** 读取当前回放房间中尚未释放的虚拟下注响应数量。 */
  async pendingPredictionResponses(): Promise<number> {
    const result = await this.proxy.command<{ pendingPredictionResponses: number }>('status');
    return result.pendingPredictionResponses;
  }
  /**
   * 设置新版德州战绩的正常记录或空列表。
   * @param empty - 是否返回空战绩列表。
   */
  configureNewRecords(empty: boolean): Promise<ProxyStatus> {
    return this.proxy.command('texas/records', { empty });
  }
  /** 释放代理暂缓的德州响应。 */
  releaseTexas(): Promise<ProxyStatus> {
    return this.proxy.command('texas/release', {});
  }
  /** 读取本轮牌桌中已拦截并由代理本地响应的操作次数。 */
  async roomActions(): Promise<RoomActionCounts> {
    const result = await this.proxy.command<{ roomActionCounts: RoomActionCounts }>('status');
    return result.roomActionCounts;
  }
}

export type RoomActionCounts = Record<'fold' | 'check' | 'call' | 'raise' | 'all_in', number>;

/**
 * 启动独立德州代理执行任务，并在结束或失败后清理代理。
 * @param task - 在已准备好的上下文或代理上执行的异步任务。
 */
export async function withTexasProxy<T>(task: (proxy: TexasProxy) => Promise<T>): Promise<T> {
  return withMitmproxy(/** 启用德州视觉夹具后向当前任务提供代理控制器。
 * @param proxy - 当前隔离的代理控制器。 */ async proxy => {
    await proxy.enableVisualFixtures();
    return task(new TexasProxy(proxy));
  }, { addonPath: path.resolve(__dirname, 'mitmproxy/addon.py') });
}

/**
 * 生成浏览器上下文使用本机代理所需的连接及证书选项。
 * @param proxy - 本轮独占的代理控制对象。
 */
export function texasProxyOptions(proxy: { server: string }): BrowserContextOptions {
  return {
    proxy: { server: proxy.server, bypass: '<-loopback>' },
    ignoreHTTPSErrors: true,
  };
}

export const test = base.extend<{ mitmproxy: TexasProxy }>({
  /**
   * 为案例提供独立游戏或弱网代理，结束后释放进程及证书目录。
   * @param fixtures - Playwright 注入的依赖，提供当前页面、上下文或已有代理。
   * @param use - 将准备好的 fixture 交给案例使用的回调。
   */
  mitmproxy: async ({}, use) => {
    await withTexasProxy(use);
  },
});

export const expect = playwrightExpect.configure({ timeout: 30_000 });
