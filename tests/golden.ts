/**
 * golden 自检：
 *  1. 现有 15 份布局必须全部通过校验器（前端不会比 C++ 严格或宽松到加载不了）
 *  2. 生成的档案结构可被 JSON 往返、字段齐全
 *  3. 10 条加载期校验各自的反例必须被抓到
 *
 * 运行：npm test
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateLayout, validateProfileDoc, hasError, requiredBytes } from '../src/validate'
import { buildProfile, serializeProfile, emptyState } from '../src/profile'
import { parseLayoutFileName, type PlcLayout, type AppState } from '../src/types'

const here = path.dirname(fileURLToPath(import.meta.url))
const goldenDir = path.join(here, 'golden')

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { passed++; return }
  failed++
  console.error(`  FAIL ${name}${detail ? ' — ' + detail : ''}`)
}

// ── 1. 现有布局全部通过 ─────────────────────────────────────────────
const files = fs.readdirSync(goldenDir).filter((f) => f.endsWith('.json')).sort()
console.log(`\n== 现有布局 golden（${files.length} 份）==`)
const state: AppState = emptyState()

for (const file of files) {
  const obj = JSON.parse(fs.readFileSync(path.join(goldenDir, file), 'utf-8'))
  const issues = validateLayout(obj, file)
  const errors = issues.filter((x) => x.level === 'error')
  check(`${file} 校验通过`, errors.length === 0,
    errors.map((e) => `${e.path}: ${e.message}`).join('; '))
  const parsed = parseLayoutFileName(file)
  check(`${file} 文件名可识别`, parsed !== null)
  if (parsed) {
    state.model = parsed.model || 'YB2514'
    state.stations.push({
      table: parsed.table,
      config: {
        Plc1ServerIP: '192.168.1.10',
        Plc1ServerPort: 5000,
        Protocol: 'MC',
        PlcReadWords: 0,
        DisplayName: obj.name || '',
      },
      layout: obj as PlcLayout,
    })
  }
  console.log(`  ${file.padEnd(22)} 槽位=${obj.slots.length} 需字节=${requiredBytes(obj)}`)
}

// ── 2. 档案生成往返 ─────────────────────────────────────────────────
console.log('\n== 档案生成 ==')
const doc = buildProfile(state)
check('format 正确', doc.format === 'mes-device-profile')
check('version=1', doc.version === 1)
check('机型写入 sections', doc.sections.AppConfig.DeviceModel === state.model)
check('工位数一致', doc.stations.length === files.length)
check('PlcReadWords 显式为 0', doc.stations.every((s) => s.config.PlcReadWords === 0))
check('DisplayName 回填布局名', doc.stations.some((s) => !!s.config.DisplayName))
const roundTrip = JSON.parse(serializeProfile(doc))
check('序列化往返一致', JSON.stringify(roundTrip) === JSON.stringify(doc))
const docIssues = validateProfileDoc(roundTrip)
check('档案内嵌布局全部合法', !hasError(docIssues),
  docIssues.filter((x) => x.level === 'error').map((x) => x.path).join(', '))

// ── 3. 校验反例 ─────────────────────────────────────────────────────
console.log('\n== 校验反例 ==')
const base = (): PlcLayout => ({
  name: 'x', minLength: 150,
  slots: [{ idIndex: 0, preIdOffset: -1, idOffset: 10, codeLenOffset: 12,
    codeOffset: 14, fields: [{ key: 'A01', offset: 20, type: 'word' }] }],
  stat: { station: '01', table: 'S_MES',
    fields: [{ key: 'S', offset: 40, type: 'word' }], triggerKeys: ['S'] },
  rules: [{ whenKey: 'A01', op: 'lt', value: 1, table: 'MES_L04' }],
})
check('基线合法', !hasError(validateLayout(base())))

const cases: Array<[string, (l: PlcLayout) => void]> = [
  ['minLength=0', (l) => { l.minLength = 0 }],
  ['slots 空', (l) => { l.slots = [] }],
  ['idOffset 缺失', (l) => { delete (l.slots[0] as unknown as Record<string, unknown>).idOffset }],
  ['codeOffset 早于码长字', (l) => { l.slots[0].codeOffset = 13 }],
  ['idIndex 越界', (l) => { l.slots[0].idIndex = 9 }],
  ['字段 key 重复', (l) => { l.slots[0].fields!.push({ key: 'A01', offset: 22 }) }],
  ['scale=0', (l) => { l.slots[0].fields![0].scale = 0 }],
  ['decimals=11', (l) => { l.slots[0].fields![0].decimals = 11 }],
  ['stat 触发键不存在', (l) => { l.stat!.triggerKeys = ['NOT_THERE'] }],
  ['规则 op 非法', (l) => { l.rules![0].op = 'xx' }],
  ['规则 whenKey 不存在', (l) => { l.rules![0].whenKey = 'NOPE' }],
  ['规则表名非法', (l) => { l.rules![0].table = 'MES-L04' }],
]
for (const [name, mutate] of cases) {
  const bad = base()
  mutate(bad)
  check(`反例被拦截：${name}`, hasError(validateLayout(bad)))
}

// 抑制规则放中间应给 warning 但不算 error（C++ 也允许，只是语义危险）
const mid = base()
mid.rules = [
  { whenKey: 'A01', op: 'eq', value: 0, table: '' },
  { whenKey: 'A01', op: 'lt', value: 1, table: 'MES_L04' },
]
const midIssues = validateLayout(mid)
check('抑制规则居中仅告警', !hasError(midIssues)
  && midIssues.some((x) => x.level === 'warning' && x.path.includes('rules[0]')))

console.log(`\n结果：${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
