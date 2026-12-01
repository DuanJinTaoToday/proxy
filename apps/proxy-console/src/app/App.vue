<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ElConfigProvider } from 'element-plus'
import { formatDocumentTitle } from './documentTitle'
import { elementLocaleOf } from './i18n'

const route = useRoute()
const { t, locale } = useI18n()
const elLocale = computed(() => elementLocaleOf(locale.value))

watchEffect(() => {
  document.title = formatDocumentTitle(route, t)
})
</script>

<template>
  <ElConfigProvider :locale="elLocale">
    <RouterView />
  </ElConfigProvider>
</template>
