/** 档案组装：严格复刻 packaging/make_profile.py 的输出结构 */
import {
  STATION_KEYS, type AppState, type DeviceProfile,
  type PlcLayout, type StationConfig,
} from './types'

const INT_KEYS = new Set([
  'Plc1ServerPort', 'PlcReadWords', 'ModbusSlaveId', 'ModbusStartReg', 'ModbusRegCount',
])

export function emptyLayout(name = '未命名工位'): PlcLayout {
  return {
    name,
    minLength: 150,
    slots: [{
      tag: '', idIndex: 0, preIdOffset: -1,
      idOffset: 10, codeLenOffset: 12, codeOffset: 14,
      fields: [],
    }],
  }
}

export function emptyState(): AppState {
  return {
    model: 'YB2514',
    note: '',
    mesIp: '127.0.0.1',
    mesPort: 6000,
    stations: [],
  }
}

/** 生成档案。现场参数全部来自表单手动填写，不读 ini。 */
export function buildProfile(state: AppState): DeviceProfile {
  const model = state.model.trim()
  const stations = state.stations.map((s) => {
    const cfg: Record<string, unknown> = {}
    for (const k of STATION_KEYS) {
      // 布局已内嵌，再写 ParserLayout 路径只会造成"两份都生效"的错觉
      if (k === 'ParserLayout') continue
      let v: unknown = s.config[k]
      if (v === undefined || v === null || v === '') continue
      if (INT_KEYS.has(k)) {
        const n = Number(v)
        if (!Number.isFinite(n)) continue
        v = n
      }
      cfg[k] = v
    }
    // 复刻 make_profile.py：显式写 0 = 按布局 requiredBytes 自动推导，
    // 不写会让 ini 里残留的旧字数继续生效。
    cfg.PlcReadWords = Number(s.config.PlcReadWords ?? 0) || 0
    if (!cfg.DisplayName && s.layout.name) cfg.DisplayName = s.layout.name

    return { table: s.table, config: cfg as StationConfig, layout: s.layout }
  })

  return {
    format: 'mes-device-profile',
    version: 1,
    model,
    note: state.note.trim() || `${model} ${stations.length} 工位设备档案`,
    sections: {
      AppConfig: { DeviceModel: model },
      TcpClientConfig: {
        TcpServerIP: state.mesIp.trim() || '127.0.0.1',
        TcpServerPort: Number(state.mesPort) || 6000,
      },
    },
    stations,
  }
}

/** 导入档案 → 回填编辑器状态 */
export function stateFromProfile(doc: DeviceProfile): AppState {
  return {
    model: doc.model || doc.sections?.AppConfig?.DeviceModel || '',
    note: doc.note || '',
    mesIp: doc.sections?.TcpClientConfig?.TcpServerIP || '127.0.0.1',
    mesPort: Number(doc.sections?.TcpClientConfig?.TcpServerPort) || 6000,
    stations: (doc.stations || []).map((s) => ({
      table: s.table,
      config: { ...s.config },
      layout: { ...s.layout },
    })),
  }
}

/** 布局 JSON 原样导出（只保留有值的键，去掉 UI 临时状态） */
export function serializeLayout(layout: PlcLayout): string {
  return JSON.stringify(layout, null, 2) + '\n'
}

export function serializeProfile(doc: DeviceProfile): string {
  return JSON.stringify(doc, null, 2) + '\n'
}
