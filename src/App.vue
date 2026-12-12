<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import FieldTable from './FieldTable.vue'
import { pickTextFile, saveTextFile } from './io'
import { validateLayout, validateProfileDoc, hasError, requiredBytes } from './validate'
import {
  buildProfile, stateFromProfile, emptyLayout, emptyState,
  serializeLayout, serializeProfile,
} from './profile'
import {
  OPS, STATION_TABLES, parseLayoutFileName,
  type AppState, type FieldSpec, type RuleSpec, type SlotSpec,
} from './types'

// ElMessage 返回句柄，包一层让提前 return 的函数保持 void 签名
function fail(msg: string): void { ElMessage.error(msg) }
function warn(msg: string): void { ElMessage.warning(msg) }

const state = reactive<AppState>(emptyState())
const currentIndex = ref(0)
const current = computed(() => state.stations[currentIndex.value] ?? null)

// 槽位折叠面板：导入/新增后默认全部展开，避免字段藏在折叠里看起来像空的
const openSlots = ref<string[]>([])
function expandAllSlots(): void {
  openSlots.value = (current.value?.layout.slots ?? []).map((_, i) => String(i))
}
function watchSlots(): void {
  // el-collapse-item 的 name 是 String(si)，新增槽位后补进展开列表
  const n = current.value?.layout.slots.length ?? 0
  const set = new Set(openSlots.value)
  for (let i = 0; i < n; i++) set.add(String(i))
  openSlots.value = [...set]
}

const issues = computed(() => state.stations.flatMap((s, i) =>
  validateLayout(s.layout, `${s.table}（第 ${i + 1} 工位）`)))
const errors = computed(() => issues.value.filter((x) => x.level === 'error'))
const warnings = computed(() => issues.value.filter((x) => x.level === 'warning'))
const canExport = computed(() => state.stations.length > 0 && errors.value.length === 0)
const bytes = computed(() => (current.value ? requiredBytes(current.value.layout) : 0))

const slotKeys = computed(() => {
  const set = new Set<string>()
  for (const s of current.value?.layout.slots ?? []) {
    for (const f of s.fields ?? []) if (f.key) set.add(f.key)
  }
  return [...set]
})
const statKeys = computed(() =>
  (current.value?.layout.stat?.fields ?? []).map((f) => f.key).filter(Boolean))

const statEnabled = computed({
  get: () => !!current.value?.layout.stat?.table,
  set: (v: boolean) => {
    if (!current.value) return
    const layout = current.value.layout
    if (v) {
      if (!layout.stat?.table) {
        layout.stat = { station: '', table: 'S_MES', fields: [], triggerKeys: [] }
      }
    } else {
      layout.stat = {}
    }
  },
})

function selectStation(i: number): void {
  currentIndex.value = i
  expandAllSlots()
}

function addStation(): void {
  const used = new Set(state.stations.map((s) => s.table))
  const free = STATION_TABLES.find((t) => !used.has(t))
  if (!free) return warn('L01~L05 都已添加')
  state.stations.push({
    table: free,
    config: {
      Plc1ServerIP: '192.168.1.10', Plc1ServerPort: 5000,
      Protocol: 'MC', PlcReadWords: 0,
    },
    layout: emptyLayout(),
  })
  currentIndex.value = state.stations.length - 1
  expandAllSlots()
}

function removeStation(i: number): void {
  state.stations.splice(i, 1)
  if (currentIndex.value >= state.stations.length) {
    currentIndex.value = Math.max(0, state.stations.length - 1)
  }
  expandAllSlots()
}

function addSlot(): void {
  if (!current.value) return
  const slots = current.value.layout.slots
  slots.push({
    tag: '', idIndex: slots.length, preIdOffset: -1,
    idOffset: 10, codeLenOffset: 12, codeOffset: 14, fields: [],
  } as SlotSpec)
  watchSlots()
}

function removeSlot(i: number): void {
  if (!current.value) return
  current.value.layout.slots.splice(i, 1)
}

function blankRule(): RuleSpec {
  return { whenKey: '', op: 'eq', value: 0, table: '', keepKeys: [] }
}
function addRule(): void {
  if (!current.value) return
  const rules = current.value.layout.rules ?? (current.value.layout.rules = [])
  rules.push(blankRule())
}
function removeRule(i: number): void {
  if (!current.value?.layout.rules) return
  current.value.layout.rules.splice(i, 1)
}

function patchRule(i: number, key: keyof RuleSpec, value: unknown): void {
  const rule = current.value?.layout.rules?.[i]
  if (rule) (rule as Record<string, unknown>)[key] = value
}

async function importLayout(): Promise<void> {
  const picked = await pickTextFile('.json')
  if (!picked) return
  let obj: unknown
  try { obj = JSON.parse(picked.text) } catch (e) {
    return fail(`JSON 解析失败：${(e as Error).message}`)
  }
  const parsed = parseLayoutFileName(picked.name)
  if (!parsed) return fail('文件名需为 <机型>_L01.json 或 L01.json')

  const found = validateLayout(obj, '导入的布局')
  if (hasError(found)) {
    return fail(`布局校验失败（${found.filter((x) => x.level === 'error').length} 项），先用记事本修正再导入`)
  }
  if (state.stations.length === 0 && parsed.model) state.model = parsed.model

  const entry = {
    table: parsed.table,
    config: {
      Plc1ServerIP: '192.168.1.10', Plc1ServerPort: 5000,
      Protocol: 'MC' as const, PlcReadWords: 0,
    },
    layout: obj as AppState['stations'][number]['layout'],
  }
  const idx = state.stations.findIndex((s) => s.table === parsed.table)
  if (idx >= 0) state.stations[idx] = entry
  else state.stations.push(entry)
  currentIndex.value = idx >= 0 ? idx : state.stations.length - 1
  expandAllSlots()
  ElMessage.success(`已导入 ${picked.name}${idx >= 0 ? '（覆盖同工位）' : ''}`)
}

async function importProfile(): Promise<void> {
  const picked = await pickTextFile('.mesprofile')
  if (!picked) return
  let obj: unknown
  try { obj = JSON.parse(picked.text) } catch (e) {
    return fail(`JSON 解析失败：${(e as Error).message}`)
  }
  const found = validateProfileDoc(obj)
  const errs = found.filter((x) => x.level === 'error')
  if (errs.length) {
    return fail(`档案校验失败：${errs[0].path} ${errs[0].message}`)
  }
  Object.assign(state, stateFromProfile(obj as ReturnType<typeof buildProfile>))
  currentIndex.value = 0
  expandAllSlots()
  ElMessage.success(`已导入档案 ${picked.name}`)
}

async function exportLayout(): Promise<void> {
  if (!current.value) return
  const suffix = current.value.table.replace('MES_', '')
  const model = state.model.trim() || 'NEW'
  await saveTextFile(`${model}_${suffix}.json`, serializeLayout(current.value.layout))
  ElMessage.success('布局 JSON 已导出')
}

async function exportProfile(): Promise<void> {
  if (!canExport.value) {
    return fail('存在校验错误，先修正再导出档案')
  }
  const doc = buildProfile(state)
  await saveTextFile(`${state.model.trim() || 'NEW'}.mesprofile`, serializeProfile(doc))
  ElMessage.success(`档案已导出（${doc.stations.length} 工位）`)
}

function resetAll(): void {
  Object.assign(state, emptyState())
  currentIndex.value = 0
  openSlots.value = []
}
</script>

<template>
  <el-container class="app">
    <el-header class="header">
      <div class="brand">
        <strong>MESTCP 配置工具</strong>
        <span class="subtitle">离线编辑解析布局 JSON 与设备档案 .mesprofile</span>
      </div>
      <div class="toolbar">
        <el-button size="small" @click="importLayout">导入布局 JSON</el-button>
        <el-button size="small" @click="importProfile">导入设备档案</el-button>
        <el-button size="small" type="primary" :disabled="!current" @click="exportLayout">
          导出布局 JSON
        </el-button>
        <el-button size="small" type="primary" :disabled="!canExport" @click="exportProfile">
          导出档案
        </el-button>
        <el-button size="small" text @click="resetAll">清空</el-button>
      </div>
    </el-header>

    <el-main class="main">
      <el-row :gutter="12">
        <el-col :span="5">
          <el-card shadow="never" class="card">
            <template #header><span class="card-title">全局参数</span></template>
            <el-form size="small" label-width="76px">
              <el-form-item label="机型">
                <el-input v-model="state.model" placeholder="YB2514" />
              </el-form-item>
              <el-form-item label="MES IP">
                <el-input v-model="state.mesIp" placeholder="127.0.0.1" />
              </el-form-item>
              <el-form-item label="MES 端口">
                <el-input-number v-model="state.mesPort" :min="1" :max="65535" :controls="false" style="width:100%" />
              </el-form-item>
              <el-form-item label="备注">
                <el-input v-model="state.note" type="textarea" :rows="2" placeholder="交付说明（可选）" />
              </el-form-item>
            </el-form>
          </el-card>

          <el-card shadow="never" class="card">
            <template #header>
              <div class="card-header">
                <span class="card-title">工位列表（{{ state.stations.length }}）</span>
                <el-button link type="primary" size="small" @click="addStation">+ 新增</el-button>
              </div>
            </template>
            <div v-if="!state.stations.length" class="empty-hint">
              先导入布局 JSON，或点「新增」手工建一份。
            </div>
            <div
              v-for="(s, i) in state.stations"
              :key="s.table + i"
              class="station-item"
              :class="{ active: i === currentIndex }"
              @click="selectStation(i)"
            >
              <span>{{ s.table }}</span>
              <span class="station-name">{{ s.layout.name || '未命名' }}</span>
              <el-button link type="danger" size="small"
                         @click.stop="removeStation(i)">删</el-button>
            </div>
          </el-card>
        </el-col>

        <el-col :span="19">
          <template v-if="current">
            <el-card shadow="never" class="card">
              <template #header><span class="card-title">基本信息 · {{ current.table }}</span></template>
              <el-form size="small" label-width="110px">
                <el-form-item label="工位显示名">
                  <el-input v-model="current.layout.name" placeholder="氦检（页签文字，不带机型前缀）" />
                </el-form-item>
                <el-form-item label="minLength">
                  <el-input-number v-model="current.layout.minLength" :min="1" :controls="false" style="width:180px" />
                  <span class="hint">数据区最小字节数，实测需 {{ bytes }} 字节</span>
                </el-form-item>
                <el-form-item label="说明">
                  <el-input v-model="current.layout._说明" type="textarea" :rows="2"
                            placeholder="给人看的注释，解析器不读（可选）" />
                </el-form-item>
              </el-form>
            </el-card>

            <el-card shadow="never" class="card">
              <template #header>
                <div class="card-header">
                  <span class="card-title">条码槽位（{{ current.layout.slots.length }}）</span>
                  <el-button link type="primary" size="small" @click="addSlot">+ 添加槽位</el-button>
                </div>
              </template>
              <el-collapse v-model="openSlots">
                <el-collapse-item v-for="(slot, si) in current.layout.slots" :key="si" :name="String(si)">
                  <template #title>
                    <span class="slot-title">
                      槽位 {{ si + 1 }}
                      <el-input v-model="slot.tag" size="small" placeholder="tag（A/B/C，可空）"
                                style="width:150px" @click.stop />
                      <span v-if="slot.repeat" class="tag-repeat">重码开</span>
                    </span>
                  </template>
                  <el-form size="small" label-width="104px">
                    <el-form-item label="idIndex">
                      <el-input-number v-model="slot.idIndex" :min="0" :max="4" :controls="false" style="width:110px" />
                      <span class="hint">currentIDs 下标 0~4</span>
                    </el-form-item>
                    <el-form-item label="preIdOffset">
                      <el-input-number v-model="slot.preIdOffset" :controls="false" style="width:110px" />
                      <span class="hint">上件 ID 偏移，-1=不比对</span>
                    </el-form-item>
                    <el-form-item label="idOffset">
                      <el-input-number v-model="slot.idOffset" :min="0" :controls="false" style="width:110px" />
                    </el-form-item>
                    <el-form-item label="codeLenOffset">
                      <el-input-number v-model="slot.codeLenOffset" :min="0" :controls="false" style="width:110px" />
                      <span class="hint">码长字偏移（2 字节）</span>
                    </el-form-item>
                    <el-form-item label="codeOffset">
                      <el-input-number v-model="slot.codeOffset" :min="0" :controls="false" style="width:110px" />
                      <span class="hint">须 ≥ codeLenOffset + 2</span>
                    </el-form-item>
                    <el-form-item label="重码 (repeat)">
                      <el-switch v-model="slot.repeat" />
                      <span class="hint">开启则额外写 REPEAT 防重表</span>
                    </el-form-item>
                    <el-form-item label="测量字段">
                      <FieldTable v-model="slot.fields as FieldSpec[]" />
                    </el-form-item>
                  </el-form>
                  <el-button link type="danger" size="small" @click="removeSlot(si)">删除此槽位</el-button>
                </el-collapse-item>
              </el-collapse>
            </el-card>

            <el-card shadow="never" class="card">
              <template #header>
                <div class="card-header">
                  <span class="card-title">产能块（stat）</span>
                  <el-switch v-model="statEnabled" active-text="启用" inactive-text="不启用" />
                </div>
              </template>
              <template v-if="statEnabled && current.layout.stat">
                <el-form size="small" label-width="104px">
                  <el-form-item label="station">
                    <el-input v-model="current.layout.stat.station" placeholder="01" style="width:140px" />
                  </el-form-item>
                  <el-form-item label="table">
                    <el-input v-model="current.layout.stat.table" placeholder="S_MES" style="width:180px" />
                  </el-form-item>
                  <el-form-item label="triggerKeys">
                    <el-select :model-value="current.layout.stat.triggerKeys || []" multiple
                               filterable style="width:320px"
                               @update:model-value="current.layout.stat!.triggerKeys = $event">
                      <el-option v-for="k in statKeys" :key="k" :label="k" :value="k" />
                    </el-select>
                    <span class="hint">这些字段原始值变化才上报</span>
                  </el-form-item>
                  <el-form-item label="产能字段">
                    <FieldTable v-model="current.layout.stat.fields as FieldSpec[]" />
                  </el-form-item>
                </el-form>
              </template>
              <div v-else class="empty-hint">不启用产能上报（无 stat 块）。</div>
            </el-card>

            <el-card shadow="never" class="card">
              <template #header>
                <div class="card-header">
                  <span class="card-title">条件规则（rules）</span>
                  <el-button link type="primary" size="small" @click="addRule">+ 添加规则</el-button>
                </div>
              </template>
              <el-table :data="current.layout.rules || []" size="small" border>
                <el-table-column label="whenKey" min-width="150">
                  <template #default="{ row, $index }">
                    <el-select :model-value="row.whenKey" filterable allow-create default-first-option
                               placeholder="探针字段" style="width:100%"
                               @update:model-value="patchRule($index, 'whenKey', $event)">
                      <el-option v-for="k in slotKeys" :key="k" :label="k" :value="k" />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column label="op" width="100">
                  <template #default="{ row, $index }">
                    <el-select :model-value="row.op" style="width:88px"
                               @update:model-value="patchRule($index, 'op', $event)">
                      <el-option v-for="op in OPS" :key="op" :label="op" :value="op" />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column label="value" width="90">
                  <template #default="{ row, $index }">
                    <el-input-number :model-value="row.value ?? 0" :controls="false" style="width:78px"
                                     @update:model-value="patchRule($index, 'value', $event)" />
                  </template>
                </el-table-column>
                <el-table-column label="table（留空=抑制）" min-width="155">
                  <template #default="{ row, $index }">
                    <el-input :model-value="row.table || ''" placeholder="MES_L04 / 空"
                              @update:model-value="patchRule($index, 'table', $event)" />
                  </template>
                </el-table-column>
                <el-table-column label="keepKeys" min-width="200">
                  <template #default="{ row, $index }">
                    <el-select :model-value="row.keepKeys || []" multiple filterable allow-create
                               default-first-option placeholder="空=保留全部" style="width:100%"
                               @update:model-value="patchRule($index, 'keepKeys', $event)">
                      <el-option v-for="k in slotKeys" :key="k" :label="k" :value="k" />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column label="操作" width="60" align="center">
                  <template #default="{ $index }">
                    <el-button link type="danger" size="small" @click="removeRule($index)">删</el-button>
                  </template>
                </el-table-column>
                <template #empty><span class="empty-hint">无规则：所有新件写默认工位表。</span></template>
              </el-table>
              <div class="hint" style="margin-top:6px">
                按顺序取第一个命中；抑制规则（table 留空）必须放最后。
              </div>
            </el-card>

            <el-card shadow="never" class="card">
              <template #header><span class="card-title">工位通讯参数（现场手填，写入档案）</span></template>
              <el-form size="small" label-width="112px">
                <el-form-item label="PLC IP">
                  <el-input v-model="current.config.Plc1ServerIP" style="width:190px" placeholder="192.168.1.10" />
                </el-form-item>
                <el-form-item label="PLC 端口">
                  <el-input-number v-model="current.config.Plc1ServerPort" :min="1" :max="65535"
                                   :controls="false" style="width:140px" />
                </el-form-item>
                <el-form-item label="协议">
                  <el-select v-model="current.config.Protocol" style="width:140px">
                    <el-option label="MC" value="MC" />
                    <el-option label="ModbusTCP" value="ModbusTCP" />
                  </el-select>
                </el-form-item>
                <el-form-item label="读取首地址">
                  <el-input v-model="current.config.PlcReadStart" style="width:190px"
                            placeholder="D4101（留空回退 D4001）" />
                  <span class="hint">MC 写 D4001/M100，Modbus 写 4001</span>
                </el-form-item>
                <el-form-item label="读取字数">
                  <el-input-number v-model="current.config.PlcReadWords" :min="0"
                                   :controls="false" style="width:140px" />
                  <span class="hint">0 = 按布局所需 {{ bytes }} 字节自动推导</span>
                </el-form-item>
                <el-form-item label="页签文字">
                  <el-input v-model="current.config.DisplayName" style="width:190px"
                            placeholder="留空则取布局 name" />
                </el-form-item>
                <template v-if="current.config.Protocol === 'ModbusTCP'">
                  <el-form-item label="从站地址">
                    <el-input-number v-model="current.config.ModbusSlaveId" :min="0" :controls="false" style="width:140px" />
                  </el-form-item>
                  <el-form-item label="起始寄存器">
                    <el-input-number v-model="current.config.ModbusStartReg" :min="0" :controls="false" style="width:140px" />
                  </el-form-item>
                  <el-form-item label="寄存器数">
                    <el-input-number v-model="current.config.ModbusRegCount" :min="0" :controls="false" style="width:140px" />
                  </el-form-item>
                </template>
              </el-form>
            </el-card>
          </template>

          <el-card v-else shadow="never" class="card">
            <el-empty description="尚未加载工位。导入布局 JSON 或点「新增」开始。" />
          </el-card>
        </el-col>
      </el-row>
    </el-main>

    <el-footer class="footer">
      <div class="footer-head">
        <el-tag v-if="errors.length === 0 && warnings.length === 0" type="success" size="small">校验通过</el-tag>
        <el-tag v-else type="error" size="small">{{ errors.length }} 错误</el-tag>
        <el-tag v-if="warnings.length" type="warning" size="small" style="margin-left:8px">
          {{ warnings.length }} 提示
        </el-tag>
        <span class="hint">校验规则与 MESTCP 加载期 10 条契约一致，错误时档案导出会被禁用。</span>
      </div>
      <div class="issue-list">
        <div v-for="(x, i) in issues" :key="i" class="issue" :class="x.level">
          <span class="issue-level">{{ x.level === 'error' ? '错误' : '提示' }}</span>
          <span class="issue-path">{{ x.path }}</span>
          <span>{{ x.message }}</span>
        </div>
        <div v-if="!issues.length" class="hint">无问题。</div>
      </div>
    </el-footer>
  </el-container>
</template>

<style scoped>
.app { height: 100%; }
.header {
  display: flex; align-items: center; justify-content: space-between;
  height: 60px; background: #fff; border-bottom: 1px solid var(--border);
  padding: 0 16px;
}
.brand strong { font-size: 17px; }
.subtitle { margin-left: 12px; color: #909399; font-size: 12px; }
.main { padding: 12px; overflow: auto; background: var(--page-bg); }
.card { margin-bottom: 12px; }
.card-title { font-weight: 600; font-size: 14px; }
.card-header { display: flex; justify-content: space-between; align-items: center; }
.station-item {
  display: flex; align-items: center; gap: 8px; padding: 7px 8px;
  border: 1px solid transparent; border-radius: 4px; cursor: pointer; font-size: 13px;
}
.station-item:hover { background: #f5f7fa; }
.station-item.active { background: #ecf5ff; border-color: #b3d8ff; }
.station-name { flex: 1; color: #606266; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slot-title { display: inline-flex; align-items: center; gap: 10px; }
.tag-repeat { color: #e6a23c; font-size: 12px; }
.hint { color: #909399; font-size: 12px; margin-left: 8px; }
.empty-hint { color: #909399; font-size: 12px; padding: 6px 0; }
.footer {
  height: auto; max-height: 170px; background: #fff;
  border-top: 1px solid var(--border); padding: 8px 16px;
}
.footer-head { display: flex; align-items: center; margin-bottom: 6px; }
.issue-list { max-height: 110px; overflow: auto; }
.issue { font-size: 12px; line-height: 20px; display: flex; gap: 10px; }
.issue.error { color: #f56c6c; }
.issue.warning { color: #e6a23c; }
.issue-level { width: 32px; flex: none; }
.issue-path { color: #606266; flex: none; min-width: 190px; }
</style>
