<script setup lang="ts">
import { FIELD_TYPES, type FieldSpec, type FieldType } from './types'

const props = defineProps<{ modelValue: FieldSpec[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: FieldSpec[]] }>()

function patch(i: number, key: keyof FieldSpec, value: unknown): void {
  const next = props.modelValue.map((f, idx) =>
    idx === i ? { ...f, [key]: value } : f)
  emit('update:modelValue', next)
}

function num(i: number, key: keyof FieldSpec, value: string): void {
  const n = Number(value)
  patch(i, key, value === '' || !Number.isFinite(n) ? value : n)
}

function add(): void {
  emit('update:modelValue', [
    ...props.modelValue,
    { key: '', offset: 0, type: 'word' as FieldType },
  ])
}

function remove(i: number): void {
  emit('update:modelValue', props.modelValue.filter((_, idx) => idx !== i))
}
</script>

<template>
  <div class="field-table">
    <el-table :data="modelValue" size="small" border stripe style="width: 100%">
      <el-table-column label="列名 key" min-width="120">
        <template #default="{ row, $index }">
          <el-input :model-value="row.key" placeholder="A12"
                    @update:model-value="patch($index, 'key', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="偏移" width="110">
        <template #default="{ row, $index }">
          <el-input-number :model-value="row.offset" :min="0" :controls="false"
                           style="width: 96px"
                           @update:model-value="patch($index, 'offset', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="类型" width="115">
        <template #default="{ row, $index }">
          <el-select :model-value="row.type || 'word'" style="width: 100px"
                     @update:model-value="patch($index, 'type', $event)">
            <el-option v-for="t in FIELD_TYPES" :key="t" :label="t" :value="t" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="scale" width="100">
        <template #default="{ row, $index }">
          <el-input :model-value="row.scale ?? ''" placeholder="1"
                    @update:model-value="num($index, 'scale', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="bias" width="90">
        <template #default="{ row, $index }">
          <el-input :model-value="row.bias ?? ''" placeholder="0"
                    @update:model-value="num($index, 'bias', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="add" width="90">
        <template #default="{ row, $index }">
          <el-input :model-value="row.add ?? ''" placeholder="0"
                    @update:model-value="num($index, 'add', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="小数位" width="90">
        <template #default="{ row, $index }">
          <el-input :model-value="row.decimals ?? ''" placeholder="-1"
                    @update:model-value="num($index, 'decimals', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="hex" width="56" align="center">
        <template #default="{ row, $index }">
          <el-checkbox :model-value="!!row.hex"
                       @update:model-value="patch($index, 'hex', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="sci" width="56" align="center">
        <template #default="{ row, $index }">
          <el-checkbox :model-value="!!row.sci"
                       @update:model-value="patch($index, 'sci', $event)" />
        </template>
      </el-table-column>
      <el-table-column label="只判不写" width="82" align="center">
        <template #default="{ row, $index }">
          <el-checkbox :model-value="row.store === false"
                       @update:model-value="patch($index, 'store', !$event)" />
        </template>
      </el-table-column>
      <el-table-column label="操作" width="62" align="center">
        <template #default="{ $index }">
          <el-button link type="danger" size="small" @click="remove($index)">删</el-button>
        </template>
      </el-table-column>
      <template #empty><span class="empty-hint">无字段。点下方按钮添加。</span></template>
    </el-table>
    <el-button size="small" style="margin-top: 8px" @click="add">+ 添加字段</el-button>
  </div>
</template>

<style scoped>
.empty-hint { color: #909399; font-size: 12px; }
.field-table :deep(.el-input__inner) { padding: 0 6px; }
</style>
