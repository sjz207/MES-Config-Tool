/** MESTCP 配置数据模型，严格对应 docs/解析布局JSON规范.md 与 make_profile.py */

export const FIELD_TYPES = ['word', 'uword', 'int32', 'float', 'string'] as const
export type FieldType = (typeof FIELD_TYPES)[number]

/** 规范允许的类型别名（编辑器里只写规范名，导入时归一化） */
export const TYPE_ALIASES: Record<string, FieldType> = {
  word: 'word', int16: 'word', short: 'word',
  uword: 'uword', uint16: 'uword', ushort: 'uword',
  int32: 'int32', int: 'int32', dint: 'int32',
  float: 'float', real: 'float',
  string: 'string', stringprefixed: 'string', code: 'string',
}

export const OPS = ['lt', 'le', 'gt', 'ge', 'eq', 'ne'] as const
export type CompareOp = (typeof OPS)[number]

export const STATION_TABLES = ['MES_L01', 'MES_L02', 'MES_L03', 'MES_L04', 'MES_L05'] as const

export interface FieldSpec {
  key: string
  offset: number
  type?: FieldType
  scale?: number
  bias?: number
  add?: number
  hex?: boolean
  sci?: boolean
  decimals?: number
  store?: boolean
}

export interface SlotSpec {
  tag?: string
  idIndex?: number
  preIdOffset?: number
  idOffset: number
  codeLenOffset: number
  codeOffset: number
  repeat?: boolean
  fields?: FieldSpec[]
}

export interface StatSpec {
  station?: string
  table?: string
  fields?: FieldSpec[]
  triggerKeys?: string[]
}

export interface RuleSpec {
  whenKey: string
  op: CompareOp | string
  value?: number
  table?: string
  keepKeys?: string[]
}

export interface PlcLayout {
  _说明?: string
  name?: string
  minLength: number
  slots: SlotSpec[]
  stat?: StatSpec
  rules?: RuleSpec[]
}

/** 档案工位节允许覆盖的键（与 deviceprofile.cpp 白名单一致） */
export const STATION_KEYS = [
  'Plc1ServerIP', 'Plc1ServerPort', 'Protocol', 'PlcReadWords',
  'PlcReadStart', 'ParserLayout', 'ModbusSlaveId', 'ModbusStartReg',
  'ModbusRegCount', 'DisplayName',
] as const

export interface StationConfig {
  Plc1ServerIP?: string
  Plc1ServerPort?: number
  Protocol?: 'MC' | 'ModbusTCP'
  PlcReadWords?: number
  PlcReadStart?: string
  ModbusSlaveId?: number
  ModbusStartReg?: number
  ModbusRegCount?: number
  DisplayName?: string
}

export interface StationEntry {
  table: string
  config: StationConfig
  layout: PlcLayout
}

export interface DeviceProfile {
  format: 'mes-device-profile'
  version: 1
  model: string
  note: string
  sections: {
    AppConfig: { DeviceModel: string }
    TcpClientConfig: { TcpServerIP: string; TcpServerPort: number }
  }
  stations: StationEntry[]
}

/** 编辑器工作状态：现场参数全部手动填，不从 ini 推断 */
export interface AppState {
  model: string
  note: string
  mesIp: string
  mesPort: number
  stations: StationEntry[]
}

export interface ValidationIssue {
  level: 'error' | 'warning'
  path: string
  message: string
}

/** 文件名 YB2514_L01.json → { model: 'YB2514', table: 'MES_L01' } */
export function parseLayoutFileName(fileName: string): { model: string; table: string } | null {
  const base = fileName.replace(/\.json$/i, '')
  const m = base.match(/^(.+)_(L0[1-5])$/i)
  if (m) return { model: m[1], table: 'MES_' + m[2].toUpperCase() }
  const g = base.match(/^(L0[1-5])$/i)
  if (g) return { model: '', table: 'MES_' + g[1].toUpperCase() }
  return null
}
