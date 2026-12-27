/**
 * Reference data for the #/docs documentation center.
 *
 * Object type numbers come from bitshares-core
 * `libraries/protocol/include/graphene/protocol/types.hpp` (protocol space, 1.x)
 * and `libraries/chain/include/graphene/chain/types.hpp` (implementation space, 2.x).
 * API groups and method signatures come from
 * `libraries/app/include/graphene/app/api.hpp` and `database_api.hpp`.
 * BSIP titles and statuses come from https://github.com/bitshares/bsips.
 */

export interface DocObjectType {
  id: string
  name: string
  zh: string
  note?: string
}

export const PROTOCOL_OBJECTS: DocObjectType[] = [
  { id: "1.0.x", name: "null", zh: "空对象", note: "无数据" },
  { id: "1.1.x", name: "base", zh: "基础对象", note: "无数据" },
  { id: "1.2.x", name: "account", zh: "账户", note: "例：1.2.0 为 committee-account" },
  { id: "1.3.x", name: "asset", zh: "资产", note: "例：1.3.0 为核心资产" },
  { id: "1.4.x", name: "force_settlement", zh: "强制清算单" },
  { id: "1.5.x", name: "committee_member", zh: "理事会成员" },
  { id: "1.6.x", name: "witness", zh: "见证人" },
  { id: "1.7.x", name: "limit_order", zh: "限价单" },
  { id: "1.8.x", name: "call_order", zh: "债仓（保证金仓位）" },
  { id: "1.9.x", name: "custom", zh: "自定义", note: "未使用" },
  { id: "1.10.x", name: "proposal", zh: "提案交易" },
  { id: "1.11.x", name: "operation_history", zh: "操作历史记录", note: "严格来说不属于协议对象" },
  { id: "1.12.x", name: "withdraw_permission", zh: "提取授权" },
  { id: "1.13.x", name: "vesting_balance", zh: "待解冻余额" },
  { id: "1.14.x", name: "worker", zh: "预算项目" },
  { id: "1.15.x", name: "balance", zh: "待领取余额" },
  { id: "1.16.x", name: "htlc", zh: "哈希时间锁合约" },
  { id: "1.17.x", name: "custom_authority", zh: "自定义权限" },
  { id: "1.18.x", name: "ticket", zh: "锁仓凭证" },
  { id: "1.19.x", name: "liquidity_pool", zh: "流动性池" },
  { id: "1.20.x", name: "samet_fund", zh: "SameT 基金" },
  { id: "1.21.x", name: "credit_offer", zh: "借贷报价" },
  { id: "1.22.x", name: "credit_deal", zh: "借贷合约" },
]

export const IMPLEMENTATION_OBJECTS: DocObjectType[] = [
  { id: "2.0.x", name: "global_property", zh: "全局属性", note: "链参数、当前见证人与理事会名单等" },
  { id: "2.1.x", name: "dynamic_global_property", zh: "动态全局属性", note: "最新区块、不可逆区块等" },
  { id: "2.2.x", name: "reserved0", zh: "保留", note: "未使用，为兼容 API 保留" },
  { id: "2.3.x", name: "asset_dynamic_data", zh: "资产动态数据", note: "流通量、累计手续费、手续费池等" },
  { id: "2.4.x", name: "asset_bitasset_data", zh: "智能币数据", note: "喂价、结算价等" },
  { id: "2.5.x", name: "account_balance", zh: "账户余额" },
  { id: "2.6.x", name: "account_statistics", zh: "账户统计" },
  { id: "2.7.x", name: "transaction_history", zh: "交易记录" },
  { id: "2.8.x", name: "block_summary", zh: "区块摘要" },
  { id: "2.9.x", name: "account_history", zh: "账户历史索引" },
  { id: "2.10.x", name: "blinded_balance", zh: "隐身余额" },
  { id: "2.11.x", name: "chain_property", zh: "链属性", note: "chain_id 等" },
  { id: "2.12.x", name: "witness_schedule", zh: "见证人排班" },
  { id: "2.13.x", name: "budget_record", zh: "预算记录" },
  { id: "2.14.x", name: "special_authority", zh: "特殊权限" },
  { id: "2.15.x", name: "buyback", zh: "回购" },
  { id: "2.16.x", name: "fba_accumulator", zh: "FBA 累计器" },
  { id: "2.17.x", name: "collateral_bid", zh: "抵押物竞价" },
  { id: "2.18.x", name: "credit_deal_summary", zh: "借贷合约汇总" },
]

export interface DocApiGroup {
  group: string
  accessor: string
  zh: string
  methods: string[]
  note: string
}

export const API_GROUPS: DocApiGroup[] = [
  { group: "login_api", accessor: "—", zh: "登录与 API 入口", methods: ["login", "logout", "get_info", "get_config", "get_available_api_sets", "database", "history", "network_broadcast", "block", "network_node", "crypto", "asset", "orders", "debug", "custom_operations"],
    note: "连接建立后最先可用的 API，用于登录并获取其他 API 组的编号。" },
  { group: "database_api", accessor: "database()", zh: "数据库只读查询", methods: ["get_objects", "get_accounts", "get_full_accounts", "get_assets", "get_block", "get_order_book", "set_subscribe_callback"],
    note: "读取链上对象、账户、资产、区块、市场、流动性池、借贷等；也提供订阅回调。" },
  { group: "history_api", accessor: "history()", zh: "账户与市场历史", methods: ["get_account_history", "get_account_history_operations", "get_relative_account_history", "get_market_history", "get_fill_order_history", "get_liquidity_pool_history"],
    note: "查询账户操作历史、成交历史、K 线与流动性池历史，需要节点启用相应插件。" },
  { group: "network_broadcast_api", accessor: "network_broadcast()", zh: "交易广播", methods: ["broadcast_transaction", "broadcast_transaction_with_callback", "broadcast_transaction_synchronous", "broadcast_block"],
    note: "把已签名交易广播到 P2P 网络。" },
  { group: "block_api", accessor: "block()", zh: "批量区块", methods: ["get_blocks"],
    note: "按区块号区间批量获取区块。" },
  { group: "network_node_api", accessor: "network_node()", zh: "P2P 节点管理", methods: ["get_info", "add_node", "get_connected_peers", "get_potential_peers", "get_advanced_node_parameters", "set_advanced_node_parameters"],
    note: "查看和调整节点的 P2P 连接，通常需要授权。" },
  { group: "crypto_api", accessor: "crypto()", zh: "隐身交易密码学计算", methods: ["blind", "blind_sum", "verify_sum", "verify_range", "range_proof_sign", "verify_range_proof_rewind", "range_get_info"],
    note: "为隐身转账（blind transfer）提供承诺与范围证明相关计算。" },
  { group: "asset_api", accessor: "asset()", zh: "资产持有人", methods: ["get_asset_holders", "get_asset_holders_count", "get_all_asset_holders"],
    note: "查询资产持有人及数量，需要节点启用相应插件。" },
  { group: "orders_api", accessor: "orders()", zh: "分组订单", methods: ["get_tracked_groups", "get_grouped_limit_orders"],
    note: "读取 grouped_orders 插件整理的分组限价单。" },
  { group: "custom_operations_api", accessor: "custom_operations()", zh: "账户链上存储", methods: ["get_storage_info"],
    note: "读取 custom_operations 插件记录的账户存储数据。" },
]

export interface DocApiMethod {
  api: string
  signature: string
  zh: string
}

export const API_METHODS: DocApiMethod[] = [
  { api: "login_api", signature: "variant login(user, password)", zh: "登录；不带参数时返回 login API 自身的编号。" },
  { api: "login_api", signature: "fc::api<database_api> database()", zh: "获取 database API 的编号，后续调用用这个编号。" },
  { api: "login_api", signature: "fc::api<history_api> history()", zh: "获取 history API 的编号。" },
  { api: "login_api", signature: "fc::api<network_broadcast_api> network_broadcast()", zh: "获取广播 API 的编号。" },
  { api: "database_api", signature: "fc::variants get_objects(ids, subscribe?)", zh: "按对象 ID 批量读取对象，例如 [\"2.1.0\"]、[\"1.2.0\"]。" },
  { api: "database_api", signature: "chain_id_type get_chain_id()", zh: "返回链 ID。" },
  { api: "database_api", signature: "global_property_object get_global_properties()", zh: "返回全局属性（2.0.x）：链参数、当前见证人等。" },
  { api: "database_api", signature: "dynamic_global_property_object get_dynamic_global_properties()", zh: "返回动态全局属性（2.1.0）：最新区块号、时间、不可逆区块等。" },
  { api: "database_api", signature: "chain_property_object get_chain_properties()", zh: "返回链属性（2.11.x），含 chain_id。" },
  { api: "database_api", signature: "optional<signed_block> get_block(block_num)", zh: "按区块号读取完整区块。" },
  { api: "database_api", signature: "optional<maybe_signed_block_header> get_block_header(block_num, with_witness_signature?)", zh: "读取区块头。" },
  { api: "database_api", signature: "processed_transaction get_transaction(block_num, trx_in_block)", zh: "按区块号和区块内序号读取交易。" },
  { api: "database_api", signature: "optional<signed_transaction> get_recent_transaction_by_id(txid)", zh: "按交易 ID 读取近期交易。" },
  { api: "database_api", signature: "vector<optional<account_object>> get_accounts(account_names_or_ids, subscribe?)", zh: "按账户名或 ID 批量读取账户对象。" },
  { api: "database_api", signature: "map<string, full_account> get_full_accounts(names_or_ids, subscribe?)", zh: "读取账户的完整信息（余额、挂单、债仓、历史等）。" },
  { api: "database_api", signature: "optional<account_object> get_account_by_name(name)", zh: "按账户名读取账户。" },
  { api: "database_api", signature: "map<string, account_id_type> lookup_accounts(lower_bound_name, limit, subscribe?)", zh: "按名称前缀顺序查找账户。" },
  { api: "database_api", signature: "uint64_t get_account_count()", zh: "返回账户总数。" },
  { api: "database_api", signature: "vector<flat_set<account_id_type>> get_key_references(keys)", zh: "查询公钥被哪些账户引用。" },
  { api: "database_api", signature: "vector<asset> get_account_balances(account_name_or_id, assets)", zh: "查询账户在指定资产上的余额；assets 为空时返回全部余额。" },
  { api: "database_api", signature: "vector<vesting_balance_object> get_vesting_balances(account_name_or_id)", zh: "查询账户的待解冻余额。" },
  { api: "database_api", signature: "vector<optional<extended_asset_object>> lookup_asset_symbols(symbols_or_ids)", zh: "按符号或 ID 读取资产（含动态数据）。" },
  { api: "database_api", signature: "vector<extended_asset_object> list_assets(lower_bound_symbol, limit)", zh: "按符号顺序分页列出资产。" },
  { api: "database_api", signature: "uint64_t get_asset_count()", zh: "返回资产总数。" },
  { api: "database_api", signature: "order_book get_order_book(base, quote, limit)", zh: "读取交易对的买卖盘。" },
  { api: "database_api", signature: "vector<limit_order_object> get_limit_orders(a, b, limit)", zh: "读取交易对的限价单。" },
  { api: "database_api", signature: "vector<call_order_object> get_call_orders(a, limit)", zh: "读取某智能币的债仓，按抵押率排序。" },
  { api: "database_api", signature: "vector<force_settlement_object> get_settle_orders(a, limit)", zh: "读取某智能币待执行的强制清算单。" },
  { api: "database_api", signature: "vector<collateral_bid_object> get_collateral_bids(a, limit, start)", zh: "读取全局清算后的抵押物竞价。" },
  { api: "database_api", signature: "market_ticker get_ticker(base, quote)", zh: "读取交易对行情：最新价、买卖价、涨跌幅等。" },
  { api: "database_api", signature: "market_volume get_24_volume(base, quote)", zh: "读取交易对 24 小时成交量。" },
  { api: "database_api", signature: "vector<market_trade> get_trade_history(base, quote, start, stop, limit)", zh: "读取交易对在时间区间内的成交记录。" },
  { api: "database_api", signature: "vector<extended_liquidity_pool_object> list_liquidity_pools(limit?, start_id?, with_statistics?)", zh: "分页列出流动性池。" },
  { api: "database_api", signature: "vector<samet_fund_object> list_samet_funds(limit?, start_id?)", zh: "分页列出 SameT 基金。" },
  { api: "database_api", signature: "vector<credit_offer_object> list_credit_offers(limit?, start_id?)", zh: "分页列出借贷报价。" },
  { api: "database_api", signature: "vector<credit_deal_object> list_credit_deals(limit?, start_id?)", zh: "分页列出借贷合约。" },
  { api: "database_api", signature: "map<string, witness_id_type> lookup_witness_accounts(lower_bound_name, limit)", zh: "按账户名查找见证人。" },
  { api: "database_api", signature: "vector<worker_object> get_all_workers(is_expired?)", zh: "列出预算项目。" },
  { api: "database_api", signature: "vector<variant> lookup_vote_ids(votes)", zh: "把投票 ID（如 0:5）解析为对应的见证人、理事会或预算项目。" },
  { api: "database_api", signature: "vector<fc::variant> get_required_fees(ops, asset_symbol_or_id)", zh: "计算一组操作所需手续费。" },
  { api: "database_api", signature: "vector<proposal_object> get_proposed_transactions(account_name_or_id)", zh: "查询与账户相关的提案交易。" },
  { api: "database_api", signature: "optional<htlc_object> get_htlc(id, subscribe?)", zh: "读取 HTLC 对象。" },
  { api: "database_api", signature: "vector<ticket_object> list_tickets(limit?, start_id?)", zh: "分页列出锁仓凭证。" },
  { api: "database_api", signature: "void set_subscribe_callback(cb, notify_remove_create)", zh: "注册订阅回调，之后对象变化会以 notice 推送。" },
  { api: "database_api", signature: "void subscribe_to_market(callback, a, b)", zh: "订阅交易对的市场变化。" },
  { api: "history_api", signature: "vector<operation_history_object> get_account_history(account_name_or_id, stop, limit, start)", zh: "读取账户操作历史。" },
  { api: "history_api", signature: "vector<operation_history_object> get_account_history_operations(account_name_or_id, operation_type, start, stop, limit)", zh: "按操作类型读取账户历史。" },
  { api: "history_api", signature: "vector<operation_history_object> get_relative_account_history(account_name_or_id, stop, limit, start)", zh: "按账户内的相对序号读取历史。" },
  { api: "history_api", signature: "vector<bucket_object> get_market_history(a, b, bucket_seconds, start, end)", zh: "读取 K 线数据。" },
  { api: "history_api", signature: "vector<order_history_object> get_fill_order_history(a, b, limit)", zh: "读取交易对的成交历史。" },
  { api: "history_api", signature: "vector<liquidity_pool_history_object> get_liquidity_pool_history(pool_id, start?, stop?, limit?, operation_type?)", zh: "读取流动性池操作历史。" },
  { api: "block_api", signature: "vector<optional<signed_block>> get_blocks(block_num_from, block_num_to)", zh: "批量读取区块。" },
  { api: "network_broadcast_api", signature: "void broadcast_transaction(trx)", zh: "广播已签名交易。" },
  { api: "network_broadcast_api", signature: "fc::variant broadcast_transaction_synchronous(trx)", zh: "广播交易并等待其被打包进区块后返回。" },
  { api: "asset_api", signature: "int64_t get_asset_holders_count(asset_symbol_or_id)", zh: "返回资产持有人数量。" },
]

export interface DocBsip {
  id: string
  title: string
  zh: string
  status: string
  created: string
  topic: string
  summary: string
  href: string
}

const BSIP_BASE = "https://github.com/bitshares/bsips/blob/master/"

export const DOC_BSIPS: DocBsip[] = [
  { id: "BSIP-0007", title: "Fee Backed Assets", zh: "手续费支持资产（FBA）", status: "Installed", created: "2015-12-16", topic: "资产",
    summary: "在市场锚定资产（MPA）和用户发行资产（UIA）之外引入手续费支持资产：资助某项功能的人可以分享该功能未来产生的手续费，类似为功能众筹。",
    href: BSIP_BASE + "bsip-0007.md" },
  { id: "BSIP-0018", title: "Revive BitAsset through buying Settlement Pool", zh: "通过购买结算池复活智能币", status: "Installed", created: "2017-06-05", topic: "智能币",
    summary: "智能币发生全局清算后基本无法继续使用。本提案允许通过抵押物竞价购买结算池，从而解除全局清算状态，让受影响的资产恢复使用。",
    href: BSIP_BASE + "bsip-0018.md" },
  { id: "BSIP-0026", title: "Refund Order Creation Fee in Originally Paid Asset on Cancel", zh: "取消订单时按原支付资产退还手续费", status: "Installed", created: "2017-10-16", topic: "DEX",
    summary: "下单手续费可以用非 BTS 资产支付，但取消未成交订单时原先退还的是 BTS，导致手续费池被机器人抽干。改为按原支付资产退还，防止手续费池被抽干。",
    href: BSIP_BASE + "bsip-0026.md" },
  { id: "BSIP-0027", title: "Asset Issuer Reclaim Fee Pool Funds", zh: "发行人取回手续费池资金", status: "Installed", created: "2017-11-02", topic: "资产",
    summary: "允许资产发行人直接从手续费池取回 BTS（对应 asset_claim_pool 操作），不必再通过构造特殊订单并取消的方式操作。",
    href: BSIP_BASE + "bsip-0027.md" },
  { id: "BSIP-0029", title: "Asset issuer change to require owner authority", zh: "更换资产发行人需 owner 权限", status: "Installed", created: "2018-01-28", topic: "资产",
    summary: "更新资产参数时不再允许顺带更换发行人；新增专门的更换发行人操作，并要求发行人的 owner 权限签名，避免 active 密钥泄露导致资产被夺走。",
    href: BSIP_BASE + "bsip-0029.md" },
  { id: "BSIP-0032", title: "Always Match Orders At Maker Price", zh: "始终按挂单方（maker）价格成交", status: "Installed", created: "2018-02-16", topic: "DEX",
    summary: "确立“始终按 maker 价格撮合”的原则：吃单的限价单与挂单的保证金追缴单撮合时，也改为按 maker 价格计算双方支付与收到的数量。",
    href: BSIP_BASE + "bsip-0032.md" },
  { id: "BSIP-0038", title: "Add target collateral ratio option to short positions", zh: "债仓增加目标抵押率选项", status: "Installed", created: "2018-03-05", topic: "智能币",
    summary: "债仓被保证金追缴时，实际卖出的抵押品往往多于恢复维持抵押率所需的数量。本提案让借款人可以控制被追缴时卖出多少抵押品。",
    href: BSIP_BASE + "bsip-0038.md" },
  { id: "BSIP-0040", title: "Custom active permissions", zh: "自定义 active 权限", status: "Milestone 1 accepted, other Milestones postponed", created: "2018-07-25", topic: "账户安全",
    summary: "为账户增加自定义权限：按操作类型映射到一组授权，使其对该操作拥有相当于 active 的权限，并可限制操作参数，实现更细粒度的账户安全控制。",
    href: BSIP_BASE + "bsip-0040.md" },
  { id: "BSIP-0043", title: "Market fee sharing", zh: "市场手续费分成", status: "Installed", created: "2018-08-23", topic: "手续费",
    summary: "资产所有者可通过 market_fee_reward_percent 把一部分市场手续费分给注册人（registrar），注册人再按推荐机制与推荐人分成。",
    href: BSIP_BASE + "bsip-0043.md" },
  { id: "BSIP-0044", title: "Hashed Time-Locked Contract", zh: "哈希时间锁合约（HTLC）", status: "Installed", created: "2018-08-22", topic: "HTLC",
    summary: "引入 HTLC：接收方在时限内揭示哈希原像即可领取锁定资产，否则到期后退回存入方。无需第三方托管，可用于跨链原子交换。",
    href: BSIP_BASE + "bsip-0044.md" },
  { id: "BSIP-0064", title: "Optional HTLC preimage length, HASH160 addition, and memo field", zh: "HTLC 原像长度可选、新增 HASH160 与备注字段", status: "Installed", created: "2019-07-09", topic: "HTLC",
    summary: "对 BSIP-0044 的三项改进：原像长度参数改为可选、允许使用 HASH160 哈希算法、增加可选的 memo 字段，以便与比特币 BIP199 兼容。",
    href: BSIP_BASE + "bsip-0064.md" },
  { id: "BSIP-0074", title: "Margin Call Fee Ratio", zh: "保证金追缴费率", status: "Installed", created: "2019-09-07", topic: "手续费",
    summary: "为保证金追缴成交收取费用，增加系统收入，用于支持智能币流动性和回购 BTS。",
    href: BSIP_BASE + "bsip-0074.md" },
  { id: "BSIP-0075", title: "Asset Owner Defines MCR and MSSR Values", zh: "由资产所有者决定 MCR 与 MSSR", status: "Installed", created: "2019-09-19", topic: "智能币",
    summary: "允许资产所有者决定维持抵押率（MCR）和最大逼空比率（MSSR）由自己还是由喂价者调整，也可以放弃修改这些参数的权利。",
    href: BSIP_BASE + "bsip-0075.md" },
  { id: "BSIP-0077", title: "Require Higher CR When Creating / Adjusting Debt Positions", zh: "开仓或调整债仓时要求更高抵押率", status: "Installed", created: "2019-09-30", topic: "智能币",
    summary: "引入初始抵押率（ICR）要求：新建债仓或调整债仓时需满足更高的抵押率，为智能币整体抵押率留出缓冲。",
    href: BSIP_BASE + "bsip-0077.md" },
  { id: "BSIP-0081", title: "Simple Maker-Taker Market Fees", zh: "简化的 maker-taker 市场手续费", status: "Installed", created: "2019-10-02", topic: "手续费",
    summary: "允许资产所有者为 maker 订单和 taker 订单分别设置市场手续费率，用于激励资产交易。取代 BSIP-0003。",
    href: BSIP_BASE + "bsip-0081.md" },
  { id: "BSIP-0085", title: "Maker order creation fee discount", zh: "maker 订单创建手续费折扣", status: "Installed", created: "2019-10-13", topic: "手续费",
    summary: "允许理事会为 maker 订单和 taker 订单设置不同的交易手续费率，通过激励做市提升 DEX 流动性。",
    href: BSIP_BASE + "bsip-0085.md" },
  { id: "BSIP-0086", title: "Share market fees to the network", zh: "市场手续费与网络分成", status: "Installed", created: "2019-11-29", topic: "手续费",
    summary: "限价单成交并产生市场手续费时，其中一部分归网络所有。例如网络分成比例为 50%、市场手续费为成交额的 0.2% 时，成交额的 0.1% 归网络。",
    href: BSIP_BASE + "bsip-0086.md" },
  { id: "BSIP-0087", title: "Force Settlement Fee", zh: "强制清算手续费", status: "Installed", created: "2020-02-23", topic: "手续费",
    summary: "为强制清算收取手续费，在智能币锚定与债仓所有者利益之间取得平衡，同时增加系统收入。",
    href: BSIP_BASE + "bsip-0087.md" },
]

export interface DocLink {
  label: string
  href: string
  zh: string
}

export const OFFICIAL_LINKS: DocLink[] = [
  { label: "BitShares Documentation", href: "https://docs.bitshares.org/en/master/", zh: "官方用户与技术文档（Graphene、DPoS 等）" },
  { label: "Graphene", href: "https://docs.bitshares.org/en/master/technology/graphene.html", zh: "Graphene 技术平台介绍" },
  { label: "Delegated Proof of Stake (DPOS)", href: "https://docs.bitshares.org/en/master/technology/dpos.html", zh: "委托权益证明共识说明" },
  { label: "BitShares Developer Portal", href: "https://docs.bitshares.dev/en/master/", zh: "官方开发者文档门户" },
  { label: "Introduction & Architectures", href: "https://docs.bitshares.dev/en/master/intro/architectures.html", zh: "架构与关键设计原则" },
  { label: "API overview", href: "https://docs.bitshares.dev/en/master/api/index_api.html", zh: "API 总览" },
  { label: "Components", href: "https://docs.bitshares.dev/en/master/components/components.html", zh: "系统组件：Operations、Objects、Database、Plugins" },
  { label: "Operations", href: "https://docs.bitshares.dev/en/master/components/lib_operations.html", zh: "Operation 组件文档" },
  { label: "Objects", href: "https://docs.bitshares.dev/en/master/components/lib_objects.html", zh: "链上对象组件文档" },
  { label: "bitshares-core Wiki", href: "https://github.com/bitshares/bitshares-core/wiki", zh: "核心开发维护的技术 Wiki" },
  { label: "Wiki: General API", href: "https://github.com/bitshares/bitshares-core/wiki/API", zh: "节点 API 与钱包 API 调用方式" },
  { label: "Wiki: Websocket Subscriptions", href: "https://github.com/bitshares/bitshares-core/wiki/Websocket-Subscriptions", zh: "WebSocket 订阅与通知" },
  { label: "Wiki: Blockchain Objects", href: "https://github.com/bitshares/bitshares-core/wiki/Blockchain-Objects", zh: "对象模型与 space.type.id" },
  { label: "Wiki: P2P network protocol", href: "https://github.com/bitshares/bitshares-core/wiki/P2P-network-protocol", zh: "P2P 网络协议" },
  { label: "Wiki: ElasticSearch Plugin", href: "https://github.com/bitshares/bitshares-core/wiki/ElasticSearch-Plugin", zh: "ElasticSearch 插件" },
  { label: "Wiki: CLI Wallet Cookbook", href: "https://github.com/bitshares/bitshares-core/wiki/CLI-Wallet-Cookbook", zh: "命令行钱包使用示例" },
  { label: "Wiki: Delayed Node", href: "https://github.com/bitshares/bitshares-core/wiki/Delayed-Node", zh: "延迟节点配置" },
  { label: "BitShares Doxygen", href: "https://bitshares.github.io/doxygen/", zh: "由源码生成的 C++ 接口文档" },
  { label: "BitShares BSIPs", href: "https://github.com/bitshares/bsips", zh: "BitShares 改进提案库" },
  { label: "bitshares-core source", href: "https://github.com/bitshares/bitshares-core", zh: "核心源码仓库" },
]
