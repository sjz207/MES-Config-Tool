/** 加载期校验，逐条对应 docs/解析布局JSON规范.md 第 10 节 */
import {
  OPS, TYPE_ALIASES, type PlcLayout, type ValidationIssue,
} from './types'

const VALID_TABLE = /^[A-Za-z0-9_]{1,64}$/

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 字段字节数，供 requiredBytes 使用；string 在 fields[] 里不占固定字节 */
export function byteSize(type: unknown): number {
  const t = TYPE_ALIASES[String(type ?? 'word').toLowerCase()] ?? 'word'
  if (t === 'int32' || t === 'float') return 4
  if (t === 'string') return 0
  return 2
}

/** 字段最远端，对应规范第 8 节；PlcReadWords=0 时程序据此推导读取字数 */
export function requiredBytes(layout: PlcLayout): number {
  let max = 0
  const take = (v: unknown) => {
    const n = Number(v)
    if (Number.isFinite(n) && n > max) max = n
  }
  for (const s of layout.slots ?? []) {
    take(Number(s.idOffset ?? -1) + 2)
    take(Number(s.codeLenOffset ?? -1) + 2)
    take(Number(s.codeOffset ?? -1))
    if (Number(s.preIdOffset ?? -1) >= 0) take(Number(s.preIdOffset) + 2)
    for (const f of s.fields ?? []) {
      const off = Number(f.offset ?? -1)
      if (off >= 0) take(off + byteSize(f.type))
    }
  }
  for (const f of layout.stat?.fields ?? []) {
    const off = Number(f.offset ?? -1)
    if (off >= 0) take(off + byteSize(f.type))
  }
  return max
}

function checkFields(
  fields: unknown, path: string, issues: ValidationIssue[],
): string[] {
  const keys: string[] = []
  if (fields === undefined || fields === null) return keys
  if (!Array.isArray(fields)) {
    issues.push({ level: 'error', path, message: '必须是数组' })
    return keys
  }
  fields.forEach((raw, i) => {
    const p = `${path}[${i}]`
    if (!isObj(raw)) {
      issues.push({ level: 'error', path: p, message: '字段必须是对象' })
      return
    }
    const key = String(raw.key ?? '')
    if (!key) issues.push({ level: 'error', path: `${p}.key`, message: '字段名不能为空' })
    else {
      if (keys.includes(key)) {
        issues.push({ level: 'error', path: `${p}.key`, message: `字段 key 重复：${key}` })
      }
      keys.push(key)
    }
    const off = raw.offset
    if (typeof off !== 'number' || !Number.isFinite(off) || off < 0 || !Number.isInteger(off)) {
      issues.push({ level: 'error', path: `${p}.offset`, message: 'offset 必须是非负整数' })
    }
    if (raw.type !== undefined) {
      const t = TYPE_ALIASES[String(raw.type).toLowerCase()]
      if (!t) issues.push({ level: 'error', path: `${p}.type`, message: `未知类型：${String(raw.type)}` })
      else if (t === 'string') {
        issues.push({ level: 'warning', path: `${p}.type`, message: 'string 仅用于码值，fields[] 里输出不了空串' })
      }
    }
    if (raw.scale !== undefined && typeof raw.scale === 'number' && raw.scale === 0) {
      issues.push({ level: 'error', path: `${p}.scale`, message: 'scale 不能为 0' })
    }
    if (raw.scale !== undefined && typeof raw.scale !== 'number') {
      issues.push({ level: 'error', path: `${p}.scale`, message: 'scale 必须是数字' })
    }
    if (raw.decimals !== undefined) {
      if (typeof raw.decimals !== 'number' || raw.decimals > 10 || !Number.isInteger(raw.decimals)) {
        issues.push({ level: 'error', path: `${p}.decimals`, message: 'decimals 必须是 ≤10 的整数（-1=整数输出）' })
      }
    }
    for (const b of ['hex', 'sci', 'store'] as const) {
      if (raw[b] !== undefined && typeof raw[b] !== 'boolean') {
        issues.push({ level: 'error', path: `${p}.${b}`, message: '必须是布尔值' })
      }
    }
  })
  return keys
}

/** 校验一份布局；issues 为空即可被 PlcLayout 加载 */
export function validateLayout(raw: unknown, base = 'layout'): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!isObj(raw)) {
    issues.push({ level: 'error', path: base, message: '根节点必须是 JSON 对象' })
    return issues
  }

  // ② minLength
  if (typeof raw.minLength !== 'number' || !Number.isFinite(raw.minLength) || raw.minLength <= 0) {
    issues.push({ level: 'error', path: `${base}.minLength`, message: '必须存在且 > 0' })
  }

  // ③ slots
  if (!Array.isArray(raw.slots) || raw.slots.length === 0) {
    issues.push({ level: 'error', path: `${base}.slots`, message: '必须存在且非空' })
  }

  const slotKeys: string[] = []
  ;(Array.isArray(raw.slots) ? raw.slots : []).forEach((slotRaw, i) => {
    const p = `${base}.slots[${i}]`
    if (!isObj(slotRaw)) {
      issues.push({ level: 'error', path: p, message: '槽位必须是对象' })
      return
    }
    // ④⑤⑥ 三个偏移 + codeOffset 约束
    const idOff = slotRaw.idOffset
    const lenOff = slotRaw.codeLenOffset
    const codeOff = slotRaw.codeOffset
    for (const [name, v] of [['idOffset', idOff], ['codeLenOffset', lenOff], ['codeOffset', codeOff]] as const) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || !Number.isInteger(v)) {
        issues.push({ level: 'error', path: `${p}.${name}`, message: '必须给出且为非负整数' })
      }
    }
    if (typeof lenOff === 'number' && typeof codeOff === 'number'
        && codeOff < lenOff + 2) {
      issues.push({ level: 'error', path: `${p}.codeOffset`, message: '码内容必须在码长字之后（codeOffset ≥ codeLenOffset + 2）' })
    }
    if (slotRaw.idIndex !== undefined) {
      const idx = slotRaw.idIndex
      if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx > 4) {
        issues.push({ level: 'error', path: `${p}.idIndex`, message: '必须在 0~4' })
      }
    }
    if (slotRaw.preIdOffset !== undefined && typeof slotRaw.preIdOffset !== 'number') {
      issues.push({ level: 'error', path: `${p}.preIdOffset`, message: '必须是数字（-1=不比对上件 ID）' })
    }
    slotKeys.push(...checkFields(slotRaw.fields, `${p}.fields`, issues))
  })

  // ⑨ stat
  const stat = raw.stat
  if (stat !== undefined && stat !== null) {
    if (!isObj(stat)) {
      issues.push({ level: 'error', path: `${base}.stat`, message: '必须是对象' })
    } else {
      const table = String(stat.table ?? '')
      if (table) {
        if (!VALID_TABLE.test(table)) {
          issues.push({ level: 'error', path: `${base}.stat.table`, message: '表名只能含字母/数字/下划线，长度 ≤64' })
        }
        if (!String(stat.station ?? '')) {
          issues.push({ level: 'error', path: `${base}.stat.station`, message: 'table 非空时 station 必填' })
        }
        if (!Array.isArray(stat.fields) || stat.fields.length === 0) {
          issues.push({ level: 'error', path: `${base}.stat.fields`, message: 'table 非空时 fields 必须非空' })
        }
        const stKeys = checkFields(stat.fields, `${base}.stat.fields`, issues)
        if (!Array.isArray(stat.triggerKeys) || stat.triggerKeys.length === 0) {
          issues.push({ level: 'error', path: `${base}.stat.triggerKeys`, message: 'table 非空时 triggerKeys 必须非空' })
        } else {
          ;(stat.triggerKeys as unknown[]).forEach((k, i) => {
            if (!stKeys.includes(String(k))) {
              issues.push({ level: 'error', path: `${base}.stat.triggerKeys[${i}]`, message: `字段 ${String(k)} 不在 stat.fields 中` })
            }
          })
        }
      }
    }
  }

  // ⑩ rules
  const rules = raw.rules
  if (rules !== undefined && rules !== null) {
    if (!Array.isArray(rules)) {
      issues.push({ level: 'error', path: `${base}.rules`, message: '必须是数组' })
    } else {
      rules.forEach((ruleRaw, i) => {
        const p = `${base}.rules[${i}]`
        if (!isObj(ruleRaw)) {
          issues.push({ level: 'error', path: p, message: '规则必须是对象' })
          return
        }
        const whenKey = String(ruleRaw.whenKey ?? '')
        if (!whenKey) issues.push({ level: 'error', path: `${p}.whenKey`, message: '不能为空' })
        else if (!slotKeys.includes(whenKey)) {
          issues.push({ level: 'error', path: `${p}.whenKey`, message: `字段 ${whenKey} 不在槽位 fields 中` })
        }
        const op = String(ruleRaw.op ?? '').toLowerCase()
        if (!(OPS as readonly string[]).includes(op)) {
          issues.push({ level: 'error', path: `${p}.op`, message: '必须是 lt/le/gt/ge/eq/ne 之一' })
        }
        if (ruleRaw.value !== undefined && typeof ruleRaw.value !== 'number') {
          issues.push({ level: 'error', path: `${p}.value`, message: '必须是数字' })
        }
        const table = String(ruleRaw.table ?? '')
        if (table && !VALID_TABLE.test(table)) {
          issues.push({ level: 'error', path: `${p}.table`, message: '表名只能含字母/数字/下划线，长度 ≤64' })
        }
        if (!table && i < rules.length - 1) {
          issues.push({ level: 'warning', path: `${p}.table`, message: '抑制规则命中即截断后续分支，建议放到最后' })
        }
      })
    }
  }

  // 提示性告警：帧长度不足以覆盖字段末端
  const need = requiredBytes(raw as unknown as PlcLayout)
  if (need > 0 && typeof raw.minLength === 'number' && raw.minLength < need) {
    issues.push({ level: 'warning', path: `${base}.minLength`, message: `字段末端需 ${need} 字节，minLength=${raw.minLength} 偏小，越界字段会被跳过` })
  }
  return issues
}

/** 档案根结构校验（不替代 C++ 白名单校验，只保证前端认得这份文件） */
export function validateProfileDoc(raw: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!isObj(raw)) {
    issues.push({ level: 'error', path: '档案', message: '根节点必须是 JSON 对象' })
    return issues
  }
  if (raw.format !== 'mes-device-profile') {
    issues.push({ level: 'error', path: 'format', message: '不是设备档案（format 应为 mes-device-profile）' })
  }
  if (raw.version !== 1) {
    issues.push({ level: 'error', path: 'version', message: '仅支持 version=1' })
  }
  if (!Array.isArray(raw.stations) || raw.stations.length === 0) {
    issues.push({ level: 'error', path: 'stations', message: '必须至少有一个工位' })
    return issues
  }
  ;(raw.stations as unknown[]).forEach((st, i) => {
    if (!isObj(st)) {
      issues.push({ level: 'error', path: `stations[${i}]`, message: '工位必须是对象' })
      return
    }
    const table = String(st.table ?? '')
    if (!(table === 'MES_L01' || table === 'MES_L02' || table === 'MES_L03'
          || table === 'MES_L04' || table === 'MES_L05')) {
      issues.push({ level: 'error', path: `stations[${i}].table`, message: `未知工位表名：${table}` })
    }
    issues.push(...validateLayout(st.layout, `stations[${i}].layout`))
  })
  return issues
}

export const hasError = (issues: ValidationIssue[]): boolean =>
  issues.some((x) => x.level === 'error')
