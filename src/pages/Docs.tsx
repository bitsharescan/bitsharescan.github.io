import { useMemo, useState, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Check, Copy } from "lucide-react"
import { CopyLinkButton } from "../components/PageTools.tsx"
import { Crumbs } from "../components/widgets.tsx"
import { TableScroll } from "../components/ui/table-scroll.tsx"
import { useTitle } from "../hooks/useQuery.ts"
import { useI18n } from "../lib/i18n.tsx"
import {
  API_GROUPS,
  API_METHODS,
  DOC_BSIPS,
  IMPLEMENTATION_OBJECTS,
  OFFICIAL_LINKS,
  PROTOCOL_OBJECTS,
  type DocObjectType,
} from "../lib/docsData.ts"
import { DOC_OPERATIONS, DOC_OP_CATEGORIES, type DocOpCategory } from "../lib/docsOperations.ts"
import { Cookbook } from "../components/DocsCookbook.tsx"

type SectionId = "architecture" | "api" | "operations" | "bsips" | "node" | "cookbook"

const SECTIONS: { id: SectionId; label: string; zh: string }[] = [
  { id: "architecture", label: "Architecture & object model", zh: "架构与对象模型" },
  { id: "api", label: "JSON-RPC / WebSocket API", zh: "JSON-RPC / WebSocket API" },
  { id: "operations", label: "All operations", zh: "Operation 全集" },
  { id: "bsips", label: "Protocol proposals (BSIPs)", zh: "重要协议提案（BSIP）" },
  { id: "node", label: "Node ops, CLI & official docs", zh: "节点运维、CLI 与官方索引" },
  { id: "cookbook", label: "Cookbook and pitfalls", zh: "实战代码与避坑指南" },
]

const SECTION_LINKS: Record<SectionId, string[]> = {
  architecture: [
    "https://docs.bitshares.org/en/master/technology/graphene.html",
    "https://docs.bitshares.org/en/master/technology/dpos.html",
    "https://docs.bitshares.dev/en/master/intro/architectures.html",
    "https://github.com/bitshares/bitshares-core/wiki/Blockchain-Objects",
    "https://github.com/bitshares/bitshares-core/wiki/P2P-network-protocol",
  ],
  api: [
    "https://docs.bitshares.dev/en/master/api/index_api.html",
    "https://github.com/bitshares/bitshares-core/wiki/API",
    "https://github.com/bitshares/bitshares-core/wiki/Websocket-Subscriptions",
    "https://bitshares.github.io/doxygen/",
  ],
  operations: [
    "https://docs.bitshares.dev/en/master/components/lib_operations.html",
    "https://github.com/bitshares/bitshares-core/blob/master/libraries/protocol/include/graphene/protocol/operations.hpp",
  ],
  bsips: ["https://github.com/bitshares/bsips"],
  cookbook: [],
  node: [
    "https://github.com/bitshares/bitshares-core/wiki/ElasticSearch-Plugin",
    "https://github.com/bitshares/bitshares-core/wiki/Delayed-Node",
    "https://github.com/bitshares/bitshares-core/wiki/CLI-Wallet-Cookbook",
    "https://docs.bitshares.dev/en/master/components/components.html",
  ],
}

const CARD = "rounded-xl border border-line bg-card"
const TH = "px-3 py-2 text-start font-medium"
const TD = "px-3 py-2 align-top"

function Code({ children }: { children: ReactNode }) {
  return <code className="break-all rounded bg-canvas px-1 py-0.5 font-mono text-[12px] text-ink">{children}</code>
}

function CodeBlock({ code, title }: { code: string; title?: string }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setDone(true)
      window.setTimeout(() => setDone(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <div className={"my-3 overflow-hidden " + CARD}>
      <div className="flex items-center justify-between gap-2 border-b border-line bg-canvas px-3 py-1.5">
        <span className="truncate font-mono text-xs text-muted">{title ?? ""}</span>
        <button type="button" onClick={copy} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-xs text-ink hover:border-link">
          {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          {done ? t("Copied!") : t("Copy")}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-[12px] leading-relaxed text-ink">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-8 text-lg font-semibold tracking-tight first:mt-0">{children}</h2>
}

function P({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-sm leading-relaxed text-ink">{children}</p>
}

function Ext({ href, children }: { href: string; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="break-all text-link hover:underline">
      {children ?? href} <span aria-hidden>↗</span>
    </a>
  )
}

function SourceLinks({ section }: { section: SectionId }) {
  const { t } = useI18n()
  return (
    <div className={"mt-8 p-4 " + CARD}>
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{t("Official sources")}</div>
      <ul className="mt-2 space-y-1 text-sm">
        {SECTION_LINKS[section].map((href) => {
          const link = OFFICIAL_LINKS.find((l) => l.href === href)
          return (
            <li key={href}>
              <Ext href={href}>{link ? link.label : href}</Ext>
              {link ? <span className="text-muted"> — {link.zh}</span> : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ObjectTable({ rows }: { rows: DocObjectType[] }) {
  const { t } = useI18n()
  return (
    <div className={"mt-3 " + CARD}>
      <TableScroll>
        <table className="w-full text-sm">
          <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th data-index-column="" className={TH}>ID</th>
              <th className={TH}>{t("Object type")}</th>
              <th className={TH}>{t("Chinese name")}</th>
              <th className={TH}>{t("Notes")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className={TD + " whitespace-nowrap font-mono text-xs"}>{row.id}</td>
                <td className={TD + " font-mono text-xs"}>{row.name}</td>
                <td className={TD}>{row.zh}</td>
                <td className={TD + " text-muted"}>{row.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  )
}

const has = (needle: string, ...parts: (string | undefined)[]) => !needle || parts.join("\n").toLowerCase().includes(needle)

function Architecture({ q }: { q: string }) {
  const proto = PROTOCOL_OBJECTS.filter((o) => has(q, o.id, o.name, o.zh, o.note))
  const impl = IMPLEMENTATION_OBJECTS.filter((o) => has(q, o.id, o.name, o.zh, o.note))
  return (
    <div>
      <H2>1.1 Graphene 引擎架构</H2>
      <P>
        BitShares 2.0 是 Graphene 技术的第一个应用。官方文档把 Graphene 描述为一个用于部署第三代加密安全去中心化账本（区块链）的工业级软件平台，可以看作实时区块链的工具包。BitShares 2.0 是一个金融智能合约平台，支持数字资产交易，以及跟踪标的资产价值的市场锚定资产（例如跟踪美元的 bitUSD）。
      </P>
      <P>开发者文档列出的关键设计原则：</P>
      <ul className="mt-2 list-disc space-y-1 ps-5 text-sm leading-relaxed text-ink">
        <li>所有状态保存在内存中（Keep everything in memory）。</li>
        <li>核心业务逻辑在单线程中执行（Keep the core business logic in a single thread）。</li>
        <li>把哈希、签名等密码学运算移出核心业务逻辑。</li>
        <li>把校验分为依赖状态（state-dependent）和不依赖状态（state-independent）两类。</li>
        <li>使用面向对象的数据模型；避免锁、原子操作等同步原语；尽量减少业务逻辑处理器中不必要的计算。</li>
      </ul>
      <P>
        主要功能包括：智能币（SmartCoins，以其他资产抵押、价值锚定美元或黄金等标的的加密货币）、高性能去中心化交易所、可读的命名账户、动态账户权限与多签、提案交易、手续费表、用户发行资产（UIA）、DPoS 共识、推荐计划和待解冻余额（vesting balance）。
      </P>

      <H2>1.2 DPoS 出块与不可逆机制</H2>
      <P>
        委托权益证明（Delegated Proof of Stake，DPoS）通过见证人（witness，早期称为 delegate）来出块。共有 N 个见证人负责签名区块，他们由网络使用者投票选出。每个区块都需要确认前一个区块由受信任的节点签名，因此不需要像工作量证明那样等待大量确认。
      </P>
      <P>
        持币人投票选出的见证人组成类似“董事会”的集合，按轮流出块。见证人是被允许生产并广播区块的权威：出块就是收集 P2P 网络中的交易，并用见证人的出块签名私钥签名。每个维护周期（maintenance interval）会重新统计全部投票，统计结果随后生效。投票采用赞成投票（Approval Voting），只投赞成票，一个账户可以同时赞成多个见证人。见证人数量由持币人投票决定，官方文档给出的最少见证人数为 11。
      </P>
      <P>
        源码中的默认参数：出块间隔 <Code>GRAPHENE_DEFAULT_BLOCK_INTERVAL</Code> 为 5 秒，维护周期 <Code>GRAPHENE_DEFAULT_MAINTENANCE_INTERVAL</Code> 为 1 天。不可逆阈值 <Code>GRAPHENE_IRREVERSIBLE_THRESHOLD</Code> 为 70%：节点把各活跃见证人确认到的区块号 <Code>last_confirmed_block_num</Code> 排序，取其中至少 70% 见证人都已确认的位置，作为最新不可逆区块 <Code>last_irreversible_block_num</Code>（记录在 <Code>dynamic_global_property_object</Code>，即 2.1.0 中）。
      </P>

      <H2>1.3 内存数据库与 space.type.id 对象编号</H2>
      <P>
        BitShares 不使用地址，而是使用对象。每个对象由唯一的 ID 标识，格式为 <Code>space.type.id</Code>：space 是命名空间，type 是对象类型，id 是该类型下的序号。例如 <Code>1.2.15</Code> 表示协议空间中的账户 15，<Code>2.1.0</Code> 表示实现空间中的动态全局属性。命名空间取值为：0 = relative_protocol_ids，1 = protocol_ids（协议对象），2 = implementation_ids（实现对象）。
      </P>
      <P>
        下表按本地 bitshares-core 源码整理：协议对象来自 <Code>libraries/protocol/include/graphene/protocol/types.hpp</Code>，实现对象来自 <Code>libraries/chain/include/graphene/chain/types.hpp</Code>。
      </P>
      <h3 className="mt-4 text-sm font-semibold">协议对象（1.x，object_type）· {proto.length}</h3>
      <ObjectTable rows={proto} />
      <h3 className="mt-4 text-sm font-semibold">实现对象（2.x，impl_object_type）· {impl.length}</h3>
      <ObjectTable rows={impl} />

      <H2>1.4 账户权限与多签权重模型</H2>
      <P>
        每个账户有 owner 和 active 两套权限。owner 用于更改 owner、active 等关键权限，active 用于日常操作（如转账）。权限结构 <Code>authority</Code> 由三部分组成：
      </P>
      <ul className="mt-2 list-disc space-y-1 ps-5 text-sm leading-relaxed text-ink">
        <li><Code>weight_threshold</Code>：通过所需的权重阈值。</li>
        <li><Code>key_auths</Code>：公钥及其权重。</li>
        <li><Code>account_auths</Code>：其他账户及其权重，可形成多级授权。</li>
        <li><Code>address_auths</Code>：地址及其权重，仅为向后兼容保留。</li>
      </ul>
      <P>
        当签名提供的权重之和达到 <Code>weight_threshold</Code> 时授权通过，由此可以实现“M-of-N”多签。若所有权重之和仍小于阈值，该权限即为不可能满足（<Code>is_impossible()</Code>）。需要多方逐步批准的操作，可以通过提案交易（<Code>proposal_create</Code> / <Code>proposal_update</Code>）收集批准后自动执行。
      </P>

      <H2>1.5 P2P 网络协议</H2>
      <P>
        BitShares 节点通过 P2P 协议互相通信。每个节点在一个 TCP 端口上接受连接；连接建立后，双方先交换密钥，之后该连接上的所有流量都用 AES-256 加密。密钥交换时，每个节点在 secp256k1 曲线上生成随机私钥并明文发送对应公钥；收到对方公钥后与自己的私钥相乘，对结果做 SHA-512 得到共享秘密，再分别派生 AES-256-CBC 的密钥和 IV。
      </P>
      <P>
        消息由 8 字节头部（4 字节小端长度 + 4 字节小端类型）加消息体组成，发送前填充到 16 字节的整数倍。消息类型定义在 <Code>libraries/net/include/graphene/net/core_messages.hpp</Code>：<Code>trx_message_type</Code> = 1000，<Code>block_message_type</Code> = 1001，核心协议消息编号在 5000–5099 之间，例如 <Code>hello_message</Code>（5006）、<Code>connection_accepted_message</Code>（5007）、<Code>connection_rejected_message</Code>（5008）、<Code>fetch_items_message</Code>（5004）。握手时双方互发 hello 消息，对方回复接受或拒绝连接。
      </P>
      <SourceLinks section="architecture" />
    </div>
  )
}

const WS_EXAMPLE = `# 连接公共节点（WebSocket）
wscat -c wss://api.bts.mobi/ws

# 1) 登录（公共节点可不带用户名密码）
> {"id":1,"method":"call","params":[1,"login",["",""]]}

# 2) 获取 database API 编号
> {"id":2,"method":"call","params":[1,"database",[]]}
< {"id":2,"result":2}

# 3) 读取动态全局属性 2.1.0
> {"id":3,"method":"call","params":[2,"get_objects",[["2.1.0"]]]}

# 4) 按名称读取账户
> {"id":4,"method":"call","params":[2,"get_accounts",[["committee-account"]]]}`

const HTTP_EXAMPLE = `# HTTP JSON-RPC：API 编号可以直接写成 API 名称
curl -s https://api.bts.mobi/rpc \\
  -H 'Content-Type: application/json' \\
  --data '{"jsonrpc":"2.0","method":"call","params":["database","get_dynamic_global_properties",[]],"id":1}'

curl -s https://api.bts.mobi/rpc \\
  -H 'Content-Type: application/json' \\
  --data '{"jsonrpc":"2.0","method":"call","params":["database","get_order_book",["BTS","CNY",10]],"id":2}'`

const SUB_EXAMPLE = `> {"id":1,"method":"call","params":[1,"login",["",""]]}
> {"id":2,"method":"call","params":[1,"database",[]]}
< {"id":2,"result":2}

# 注册订阅回调，回调 ID 自选（这里用 200）
> {"id":3,"method":"call","params":[2,"set_subscribe_callback",[200,false]]}

# 之后读取过的对象发生变化时，节点推送 notice
< {"method":"notice","params":[200,[[{"id":"2.1.0", ... }]]]}

# 订阅新区块
> {"id":4,"method":"call","params":[2,"set_block_applied_callback",[201]]}

# 取消全部订阅
> {"id":5,"method":"call","params":[2,"cancel_all_subscriptions",[]]}`


const NO_TRY = new Set(["login", "set_subscribe_callback", "subscribe_to_market", "broadcast_transaction", "broadcast_transaction_synchronous", "broadcast_transaction_with_callback", "broadcast_block"])

const TRY_PARAMS: Record<string, string> = {
  database: "[]",
  history: "[]",
  network_broadcast: "[]",
  get_objects: '[["2.1.0"]]',
  get_chain_id: "[]",
  get_global_properties: "[]",
  get_dynamic_global_properties: "[]",
  get_chain_properties: "[]",
  get_block: "[1]",
  get_block_header: "[1]",
  get_transaction: "[1, 0]",
  get_accounts: '[["committee-account"]]',
  get_full_accounts: '[["committee-account"], false]',
  get_account_by_name: '["committee-account"]',
  lookup_accounts: '["a", 10]',
  get_account_count: "[]",
  get_account_balances: '["committee-account", []]',
  get_vesting_balances: '["committee-account"]',
  lookup_asset_symbols: '[["BTS"]]',
  list_assets: '["A", 10]',
  get_asset_count: "[]",
  get_order_book: '["BTS", "CNY", 10]',
  get_limit_orders: '["BTS", "CNY", 10]',
  get_ticker: '["BTS", "CNY"]',
  get_24_volume: '["BTS", "CNY"]',
  list_liquidity_pools: "[10]",
  get_account_history: '["committee-account", "1.11.0", 10, "1.11.0"]',
  get_blocks: "[1, 2]",
  get_asset_holders_count: '["BTS"]',
}

function methodName(signature: string) {
  const m = signature.match(/([A-Za-z0-9_]+)\s*\(/)
  return m ? m[1] : signature
}

function tryHref(api: string, signature: string) {
  const method = methodName(signature)
  const params = TRY_PARAMS[method] ?? "[]"
  const q = new URLSearchParams({ tab: "rpc", api, method, params })
  return "/dev-tools?" + q.toString()
}

function Api({ q }: { q: string }) {
  const { t } = useI18n()
  const groups = API_GROUPS.filter((g) => has(q, g.group, g.zh, g.note, ...g.methods))
  const methods = API_METHODS.filter((m) => has(q, m.api, m.signature, m.zh))
  return (
    <div>
      <H2>2.1 连接方式：WebSocket 与 HTTP RPC</H2>
      <P>
        要与 BitShares 对接，可以通过 RPC（远程过程调用）和 WebSocket 调用与通知访问全节点（只读监控），或访问 cli_wallet（涉及资金操作）。所有 API 调用和返回都使用 JSON。节点需要用 <Code>--rpc-endpoint</Code> 开启 RPC，例如 <Code>--rpc-endpoint=127.0.0.1:8090</Code>。
      </P>
      <P>
        开启 RPC 后，最初可用两个 API：编号 0 的 <Code>database</Code> 提供数据库只读访问；编号 1 的 <Code>login</Code> 用于登录并获取其他受限 API。调用格式为 <Code>{"{"}"method":"call","params":[API编号, 方法名, [参数]]{"}"}</Code>。通过 HTTP 调用时，API 编号可以换成 API 名称，例如 <Code>"database"</Code>。注意：database API 的编号需要通过 <Code>login</Code> API 的 <Code>database()</Code> 获取，不保证固定为某个数字。
      </P>
      <CodeBlock title="WebSocket · wss://api.bts.mobi/ws" code={WS_EXAMPLE} />
      <CodeBlock title="HTTP · https://api.bts.mobi/rpc" code={HTTP_EXAMPLE} />
      <P>
        受限 API 可以通过 <Code>api-access</Code> 文件按用户授权。WebSocket 下先调用 <Code>login(user, password)</Code>，再调用对应的 API 获取函数；HTTP 下可以使用 Basic 认证。
      </P>

      <H2>2.2 API 组总览</H2>
      <P>下表来自 <Code>libraries/app/include/graphene/app/api.hpp</Code> 中各 API 类的 <Code>FC_API</Code> 定义。</P>
      <div className={"mt-3 " + CARD}>
        <TableScroll>
          <table className="w-full text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className={TH}>{t("API group")}</th>
                <th className={TH}>{t("Obtained via")}</th>
                <th className={TH}>{t("Purpose")}</th>
                <th className={TH}>{t("Methods")}</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.group} className="border-t border-line">
                  <td className={TD + " whitespace-nowrap font-mono text-xs"}>{g.group}</td>
                  <td className={TD + " whitespace-nowrap font-mono text-xs"}>{g.accessor}</td>
                  <td className={TD}><div>{g.zh}</div><div className="text-xs text-muted">{g.note}</div></td>
                  <td className={TD + " font-mono text-xs"}>{g.methods.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>

      <H2>2.3 高频 API 方法速查 · {methods.length}</H2>
      <div className={"mt-3 " + CARD}>
        <TableScroll>
          <table className="w-full text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className={TH}>API</th>
                <th className={TH}>{t("Method signature")}</th>
                <th className={TH}>{t("Description")}</th>
                <th className={TH}>{t("Try it")}</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => (
                <tr key={m.api + m.signature} className="border-t border-line">
                  <td className={TD + " whitespace-nowrap font-mono text-xs"}>{m.api}</td>
                  <td className={TD + " font-mono text-xs"}>{m.signature}</td>
                  <td className={TD}>{m.zh}</td>
                  <td className={TD + " whitespace-nowrap"}>
                    {NO_TRY.has(methodName(m.signature)) ? <span className="text-xs text-muted">—</span> : (
                      <Link to={tryHref(m.api, m.signature)} className="text-xs text-link hover:underline">{t("Try it")}</Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>

      <H2>2.4 WebSocket 订阅与回调</H2>
      <P>
        订阅只能通过 WebSocket 使用。先获取 database API 编号，再调用 <Code>set_subscribe_callback(cb, notify_remove_create)</Code> 注册回调。默认开启自动订阅：之后通过 <Code>get_objects</Code>、<Code>get_accounts</Code>、<Code>get_full_accounts</Code>、<Code>get_assets</Code> 等接口读取过的对象，一旦变化就会以 <Code>notice</Code> 消息推送。<Code>notify_remove_create</Code> 为 true 时，还会通知所有新建对象和被删除对象的 ID（需要服务端允许）。可用 <Code>set_auto_subscription(false)</Code> 关闭自动订阅。
      </P>
      <ul className="mt-2 list-disc space-y-1 ps-5 text-sm leading-relaxed text-ink">
        <li><Code>set_pending_transaction_callback(cb)</Code>：有交易被写入数据库（尚未确认）时通知。</li>
        <li><Code>set_block_applied_callback(cb)</Code>：每当有区块应用到链上时通知。</li>
        <li><Code>subscribe_to_market(callback, a, b)</Code> / <Code>unsubscribe_from_market(a, b)</Code>：订阅或取消订阅交易对。</li>
        <li><Code>cancel_all_subscriptions()</Code>：取消全部对象与市场订阅。</li>
      </ul>
      <CodeBlock title="WebSocket subscriptions" code={SUB_EXAMPLE} />
      <SourceLinks section="api" />
    </div>
  )
}

type OpFilter = "all" | "virtual" | DocOpCategory

function Operations({ q }: { q: string }) {
  const { t } = useI18n()
  const [filter, setFilter] = useState<OpFilter>("all")
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return DOC_OPERATIONS.filter((op) => {
      if (filter === "virtual" && !op.virtual) return false
      if (filter !== "all" && filter !== "virtual" && op.category !== filter) return false
      if (!needle) return true
      const idText = String(op.id)
      if (/^\d+$/.test(needle)) return idText === needle
      return [op.name, op.name.replace(/_operation$/, ""), op.zh, op.desc, ...op.fields].join("\n").toLowerCase().includes(needle)
    })
  }, [filter, q])
  const virtualCount = DOC_OPERATIONS.filter((op) => op.virtual).length
  const pill = (active: boolean) =>
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium " +
    (active ? "border-link bg-tint text-link" : "border-line text-ink hover:border-link")
  const options: { value: OpFilter; label: string; count: number }[] = [
    { value: "all", label: t("All"), count: DOC_OPERATIONS.length },
    ...DOC_OP_CATEGORIES.map((c) => ({ value: c.id as OpFilter, label: t(c.label), count: DOC_OPERATIONS.filter((op) => op.category === c.id).length })),
    { value: "virtual", label: t("Virtual operations"), count: virtualCount },
  ]
  const catLabel = (id: DocOpCategory) => t(DOC_OP_CATEGORIES.find((c) => c.id === id)?.label ?? id)
  return (
    <div>
      <H2>3. Operation 全集（0 – {DOC_OPERATIONS.length - 1}）</H2>
      <P>
        Operation 是交易中执行的具体动作。编号与名称取自 bitshares-core <Code>libraries/protocol/include/graphene/protocol/operations.hpp</Code> 中的 <Code>operation</Code> 静态变体（static_variant），共 {DOC_OPERATIONS.length} 个，编号 0 至 {DOC_OPERATIONS.length - 1}，其中 {virtualCount} 个是虚拟操作（VIRTUAL）。虚拟操作不能由用户发起，只能由链上逻辑自动生成并记录在历史中。字段取自各操作对应的头文件；带“?”的字段为可选字段。
      </P>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t("Category")}>
        {options.map((o) => (
          <button key={o.value} type="button" onClick={() => setFilter(o.value)} aria-pressed={filter === o.value} className={pill(filter === o.value)}>
            {o.label}
            <span className="tabular-nums text-muted">{o.count}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">{t("{count} operations shown", { count: rows.length })}</p>
      <div className="mt-2 space-y-2">
        {rows.map((op) => (
          <article key={op.id} id={"op-" + op.id} className={"p-3 " + CARD}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-md bg-tint px-1.5 font-mono text-xs font-semibold text-link">{op.id}</span>
              <span className="break-all font-mono text-sm font-medium text-ink">{op.name}</span>
              <span className="text-sm text-ink">{op.zh}</span>
              <span className={"rounded-full px-2 py-0.5 text-[11px] " + (op.virtual ? "bg-chip text-danger" : "bg-chip text-success")}>
                {op.virtual ? t("Virtual") : t("Normal")}
              </span>
              <span className="rounded-full bg-chip px-2 py-0.5 text-[11px] text-muted">{catLabel(op.category)}</span>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-ink">{op.desc}</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {op.fields.map((f) => (
                <code key={f} className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-muted">{f}</code>
              ))}
            </div>
          </article>
        ))}
        {rows.length === 0 ? <div className={"p-6 text-center text-sm text-muted " + CARD}>{t("No matching operations")}</div> : null}
      </div>
      <SourceLinks section="operations" />
    </div>
  )
}

function Bsips({ q }: { q: string }) {
  const { t } = useI18n()
  const rows = DOC_BSIPS.filter((b) => has(q, b.id, b.title, b.zh, b.summary, b.topic, b.status))
  return (
    <div>
      <H2>4. 重要协议提案（BSIPs）</H2>
      <P>
        BSIP（BitShares Improvement Proposal）是 BitShares 的改进提案。下表挑选了 {DOC_BSIPS.length} 个与协议相关、多数已实施（Installed）的核心提案，按编号排列。标题、状态和创建日期以 <Ext href="https://github.com/bitshares/bsips">bitshares/bsips</Ext> 仓库原文为准。
      </P>
      <div className="mt-3 space-y-2">
        {rows.map((b) => (
          <article key={b.id} className={"p-3 " + CARD}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold text-link">{b.id}</span>
              <span className="text-sm font-medium text-ink">{b.zh}</span>
              <span className="rounded-full bg-chip px-2 py-0.5 text-[11px] text-muted">{b.topic}</span>
              <span className={"rounded-full px-2 py-0.5 text-[11px] " + (b.status === "Installed" ? "bg-chip text-success" : "bg-chip text-ink")}>{b.status}</span>
            </div>
            <div className="mt-1 text-xs text-muted">
              {b.title} · {t("Created")}: {b.created}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-ink">{b.summary}</p>
            <div className="mt-1.5 text-xs"><Ext href={b.href}>{t("Original proposal")}</Ext></div>
          </article>
        ))}
        {rows.length === 0 ? <div className={"p-6 text-center text-sm text-muted " + CARD}>{t("No results")}</div> : null}
      </div>
      <SourceLinks section="bsips" />
    </div>
  )
}

const CLI_COMMANDS: [string, string][] = [
  ["set_password <password>", "设置钱包密码。"],
  ["unlock <password>", "解锁钱包。"],
  ["lock", "锁定钱包。"],
  ["is_locked", "查询钱包是否锁定。"],
  ["import_key <account> <wif>", "导入账户私钥。"],
  ["list_my_accounts", "列出钱包中的账户。"],
  ["list_account_balances <account>", "列出账户余额。"],
  ["suggest_brain_key", "生成脑钱包密钥建议。"],
  ["create_account_with_brain_key ...", "用脑钱包密钥注册新账户。"],
  ["upgrade_account <account> true", "升级为终身会员。"],
  ["transfer <from> <to> <amount> <asset> <memo> true", "转账。"],
  ["sell_asset / cancel_order", "挂限价单 / 取消限价单。"],
  ["borrow_asset", "借入智能币，调整债仓。"],
  ["create_asset / issue_asset / reserve_asset", "创建、发行、销毁资产。"],
  ["publish_asset_feed", "发布喂价。"],
  ["create_witness / create_committee_member", "登记见证人 / 理事会成员。"],
  ["vote_for_witness / vote_for_committee_member", "投票给见证人 / 理事会成员。"],
  ["set_voting_proxy <account> <proxy>", "设置代理投票账户。"],
  ["approve_proposal", "批准提案。"],
  ["get_object <id>", "按 space.type.id 读取对象。"],
  ["get_account_history <account> <limit>", "读取账户历史。"],
  ["htlc_create / htlc_redeem / htlc_extend", "HTLC 创建、赎回、延期。"],
  ["sign_message / verify_message", "签名消息 / 验证签名。"],
  ["dump_private_keys", "导出钱包中的私钥（敏感）。"],
]

const ES_OPTIONS: [string, string][] = [
  ["elasticsearch-node-url", "ES 地址，默认 http://localhost:9200/。"],
  ["elasticsearch-bulk-replay", "重放时每批写入的文档数，默认 10000。"],
  ["elasticsearch-bulk-sync", "同步状态下每批写入的文档数，默认 100。"],
  ["elasticsearch-basic-auth", "受保护数据库的用户名和密码。"],
  ["elasticsearch-index-prefix", "索引前缀，默认 bitshares-。"],
  ["elasticsearch-operation-object", "把操作保存为对象，便于按操作字段搜索，默认开启。"],
  ["elasticsearch-operation-string", "把操作保存为字符串，供 get_account_history 等历史接口从 ES 查询，默认关闭。"],
  ["elasticsearch-mode", "工作模式：only_save(0)、only_query(1)、all(2)，默认 0。"],
  ["elasticsearch-start-es-after-block", "从指定区块之后开始写入 ES，用于崩溃后恢复。"],
  ["es-objects-index-prefix", "es_objects 插件的索引前缀，默认 objects-。"],
  ["es-objects-keep-only-current", "只保留对象的当前状态。"],
]

const DELAYED_CONFIG = `p2p-endpoint = 127.0.0.1:0
seed-nodes = []
plugins = delayed_node account_history api_helper_indexes
trusted-node = 127.0.0.1:8090`

function NodeOps({ q }: { q: string }) {
  const { t } = useI18n()
  const cli = CLI_COMMANDS.filter(([c, d]) => has(q, c, d))
  const links = OFFICIAL_LINKS.filter((l) => has(q, l.label, l.zh, l.href))
  return (
    <div>
      <H2>5.1 全节点、见证人节点与延迟节点</H2>
      <P>
        <Code>witness_node</Code> 是 BitShares 的节点程序，<Code>cli_wallet</Code> 是命令行钱包。节点只能回答链上查询；钱包负责管理账户和私钥，并通过节点连接网络。交易所等需要可靠数据的场景，官方 Wiki 建议自行运行全节点。
      </P>
      <ul className="mt-2 list-disc space-y-1 ps-5 text-sm leading-relaxed text-ink">
        <li><strong>全节点 / API 节点</strong>：同步并验证全部区块，通过 <Code>--rpc-endpoint</Code> 对外提供 API，本身不出块。</li>
        <li><strong>见证人节点</strong>：启用 witness 插件，配置 <Code>witness-id</Code> 和 <Code>private-key</Code>（出块签名密钥对），在轮到自己时生产区块。</li>
        <li><strong>延迟节点</strong>：现在由 <Code>witness_node</Code> 加 <Code>delayed_node</Code> 插件实现。关闭 P2P（<Code>seed-nodes = []</Code>、<Code>p2p-endpoint = 127.0.0.1:0</Code>），并通过 <Code>trusted-node</Code> 从一个受信任节点的 RPC 拉取区块。</li>
      </ul>
      <CodeBlock title="delayed node · config.ini" code={DELAYED_CONFIG} />

      <H2>5.2 ElasticSearch 插件</H2>
      <P>
        ElasticSearch 插件套件把完整的账户历史和对象数据写入 ES 索引，解决三个问题：保存全部账户历史所需内存过大、需要在操作字段内快速搜索、需要按任意字段快速查找对象。<Code>elasticsearch</Code> 插件随每个区块提取操作并写入 ES，操作的所有字段都会建立索引；<Code>es_objects</Code> 插件按配置索引指定类型的对象（账户、资产、余额、提案等）。两者都会先在插件内部积累数据，再以 <Code>_bulk</Code> 批量写入。
      </P>
      <CodeBlock title="witness_node" code={'./programs/witness_node/witness_node --plugins "elasticsearch es_objects"'} />
      <CodeBlock
        title="检查索引"
        code={`curl -X GET 'http://localhost:9200/_cat/indices'

curl -X GET 'http://localhost:9200/bitshares-*/data/_count?pretty=true' \\
  -H 'Content-Type: application/json' \\
  -d '{"query":{"bool":{"must":[{"match_all":{}}]}}}'
# 把 bitshares-* 换成 objects-* 可检查对象索引`}
      />
      <div className={"mt-3 " + CARD}>
        <TableScroll>
          <table className="w-full text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr><th className={TH}>{t("Option")}</th><th className={TH}>{t("Description")}</th></tr>
            </thead>
            <tbody>
              {ES_OPTIONS.map(([o, d]) => (
                <tr key={o} className="border-t border-line">
                  <td className={TD + " font-mono text-xs"}>{o}</td>
                  <td className={TD}>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>

      <H2>5.3 cli_wallet 常用命令 · {cli.length}</H2>
      <P>
        命令名以 bitshares-core <Code>libraries/wallet/include/graphene/wallet/wallet.hpp</Code> 中 <Code>wallet_api</Code> 的 <Code>FC_API</Code> 为准。钱包也可以用 <Code>--rpc-endpoint</Code> 把命令作为钱包 API 提供；此时私钥等敏感数据可通过 RPC 访问，应只对本机或可信地址开放。
      </P>
      <div className={"mt-3 " + CARD}>
        <TableScroll>
          <table className="w-full text-sm">
            <thead className="bg-canvas text-[11px] uppercase tracking-wide text-muted">
              <tr><th className={TH}>{t("Command")}</th><th className={TH}>{t("Description")}</th></tr>
            </thead>
            <tbody>
              {cli.map(([c, d]) => (
                <tr key={c} className="border-t border-line">
                  <td className={TD + " font-mono text-xs"}>{c}</td>
                  <td className={TD}>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>

      <H2>5.4 官方原版文档索引</H2>
      <div className={"mt-3 " + CARD}>
        <ul className="divide-y divide-line">
          {links.map((l) => (
            <li key={l.href} className="px-3 py-2 text-sm">
              <Ext href={l.href}>{l.label}</Ext>
              <span className="text-muted"> — {l.zh}</span>
            </li>
          ))}
        </ul>
      </div>
      <SourceLinks section="node" />
    </div>
  )
}

export default function Docs() {
  const { t, lang } = useI18n()
  useTitle("BitShares technical docs")
  const [params, setParams] = useSearchParams()
  const sectionParam = params.get("section")
  const section: SectionId = SECTIONS.some((s) => s.id === sectionParam) ? (sectionParam as SectionId) : "architecture"
  const query = params.get("q") ?? ""

  function update(next: { section?: SectionId; q?: string }) {
    const copy = new URLSearchParams(params)
    if (next.section) {
      if (next.section === "architecture") copy.delete("section")
      else copy.set("section", next.section)
    }
    if (next.q !== undefined) {
      if (next.q) copy.set("q", next.q)
      else copy.delete("q")
    }
    setParams(copy, { replace: true })
  }

  const q = query.trim().toLowerCase()
  const current = SECTIONS.find((s) => s.id === section)!
  const navButton = (active: boolean) =>
    "flex w-full items-center rounded-md px-2 py-1.5 text-start text-sm " + (active ? "bg-tint text-link" : "text-ink hover:bg-canvas")
  const pill = (active: boolean) =>
    "inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-xs font-medium " +
    (active ? "border-link bg-tint text-link" : "border-line text-ink hover:border-link")

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "BitShares technical docs" }]} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("BitShares technical docs")}</h1>
        <CopyLinkButton iconOnly />
      </div>
      <p className="mt-1 max-w-3xl text-sm text-muted">{t("Translated and organized from the official BitShares documentation and the bitshares-core source: architecture, APIs, all operations, BSIPs and node operations.")}</p>
      {lang === "zh" || lang === "zh-TW" ? null : <p className="mt-1 max-w-3xl text-xs text-muted">{t("Documentation content is written in Chinese.")}</p>}
      <p className="mt-1 flex flex-wrap gap-3 text-xs">
        <Link to="/dev-tools" className="text-link hover:underline">{t("Developer tools")}</Link>
        <Link to="/tx-tools" className="text-link hover:underline">{t("Fee & signature tools")}</Link>
        <Link to="/tx-tools?tab=builder" className="text-link hover:underline">{t("Unsigned transaction builder")}</Link>
        <Link to="/dev-tools?tab=crypto" className="text-link hover:underline">{t("Offline key & memo inspector")}</Link>
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            update({ q: e.target.value })
          }}
          placeholder={t("Search docs: operation ID, name, API, object, BSIP…")}
          aria-label={t("Search docs")}
          className="h-9 w-full max-w-md rounded-lg border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-link"
        />
      </div>

      {/* Mobile: horizontally scrolling section pills. */}
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:hidden" aria-label={t("Sections")}>
        {SECTIONS.map((s, i) => (
          <button key={s.id} type="button" onClick={() => update({ section: s.id })} aria-pressed={section === s.id} className={pill(section === s.id)}>
            {i + 1}. {t(s.label)}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav className="sticky top-20 rounded-xl border border-line bg-card p-2" aria-label={t("Sections")}>
            <div className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Sections")}</div>
            {SECTIONS.map((s, i) => (
              <button key={s.id} type="button" onClick={() => update({ section: s.id })} aria-pressed={section === s.id} className={navButton(section === s.id)}>
                <span className="me-2 tabular-nums text-muted">{i + 1}</span>
                <span>{t(s.label)}</span>
              </button>
            ))}
          </nav>
        </aside>
        <div className="min-w-0">
          <div className="sr-only">{current.zh}</div>
          {section === "architecture" ? <Architecture q={q} /> : null}
          {section === "api" ? <Api q={q} /> : null}
          {section === "operations" ? <Operations q={q} /> : null}
          {section === "bsips" ? <Bsips q={q} /> : null}
          {section === "node" ? <NodeOps q={q} /> : null}
          {section === "cookbook" ? <Cookbook /> : null}
        </div>
      </div>
    </div>
  )
}
