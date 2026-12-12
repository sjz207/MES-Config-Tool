# MESTCP 离线配置工具

独立前端仓库，用来离线编辑 MESTCP 的**解析布局 JSON** 和**设备档案 `.mesprofile`**。纯浏览器运行，不依赖后端，生成的文件可被 MESTCP 直接加载。

## 启动

```bash
npm install
npm run dev          # 开发预览
npm run build        # 产出 dist/
```

`dist/index.html` 可直接双击离线打开（`base: './'`，无需 HTTP 服务）。Chrome / Edge 下会调用原生文件选择器；其他环境自动降级为 `<input type=file>` + 下载。

也可在线使用：**https://sjz207.github.io/MES-Config-Tool/**（GitHub Pages，推送到 master 后由 Actions 自动构建部署）。在线版同样纯前端、不上传任何配置数据——所有文件读写都在本机浏览器完成。

## 工作流

1. **导入**：点「导入布局 JSON」选 `<机型>_L01.json` 这类文件，或「导入设备档案」直接打开现成的 `.mesprofile` 反向编辑。
2. **编辑**：左侧选工位，右侧依次改基本信息、槽位、产能块、规则。字段和规则的下拉项从已填字段自动收集，减少手抖。
3. **填现场参数**：每个工位的 PLC IP / 端口 / 协议 / 读取首地址 / 读取字数，以及全局的机型、MES IP / 端口，**全部手动填写**，不从 ini 推断。
4. **校验**：底部实时显示问题。有 error 时「导出档案」按钮禁用；warning（如抑制规则位置不当）不阻塞导出。
5. **导出**：
   - 「导出布局 JSON」→ `<机型>_L0x.json`，放到 MESTCP 的 `devices/` 目录。
   - 「导出档案」→ `<机型>.mesprofile`，用 MESTCP 托盘菜单「切换设备档案…」导入（密码 `YBZN`），程序会自动重启生效。

> 注意：档案内嵌的布局**优先于** `devices/` 下的同名 JSON。若用档案部署，改了布局 JSON 也必须重新生成档案。

## 数据契约来源

| 前端实现 | 依据 |
|---|---|
| 字段类型、默认值、加载期校验 10 条 | `MESTCP/docs/解析布局JSON规范.md` |
| 档案结构、白名单键、`PlcReadWords=0` 语义 | `MESTCP/packaging/make_profile.py`、`src/service/deviceprofile.cpp` |
| 读取首地址 `PlcReadStart` | `MESTCP/src/api/appconfig.cpp`、`src/sqllite/plctcp.cpp` |

`tests/golden/` 放了 MESTCP 现有 15 份布局的快照，`npm test` 会验证：

- 15 份布局全部通过前端校验器（防止前端比 C++ 更严或更松）
- 生成的档案结构可 JSON 往返、字段齐全
- 10 条校验规则各自的反例都被拦截

## 目录结构

```
src/
  types.ts       数据模型与常量
  validate.ts    加载期校验 + requiredBytes 计算
  profile.ts     档案组装（复刻 make_profile.py）
  io.ts          文件读写抽象层（离线实现）
  FieldTable.vue 字段表格（槽位与产能块复用）
  App.vue        主界面
tests/
  golden.ts      自检脚本
  golden/        15 份布局快照
```

## 未来上服务器

组件只通过 `io.ts` 的 `pickTextFile()` / `saveTextFile()` 读写文件。服务器版把这两个函数换成 REST 调用（模板库、版本管理、下发工位机），界面代码不用改。校验规则届时建议挪到后端统一，前端校验降级为即时提示。
