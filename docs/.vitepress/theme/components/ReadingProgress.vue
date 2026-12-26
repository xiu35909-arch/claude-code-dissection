<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useData } from 'vitepress'

const { frontmatter } = useData()
const progress = ref(0)
let ticking = false

function update() {
  ticking = false
  const doc = document.documentElement
  const max = doc.scrollHeight - window.innerHeight
  progress.value = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0
}

function onScroll() {
  if (!ticking) {
    ticking = true
    window.requestAnimationFrame(update)
  }
}

onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
  update()
})

onUnmounted(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
})
</script>

<template>
  <div
    v-if="frontmatter.layout !== 'home' && frontmatter.layout !== false"
    class="cc-progress"
    aria-hidden="true"
  >
    <span :style="{ transform: `scaleX(${progress / 100})` }" />
  </div>
</template>

<style scoped>
.cc-progress {
  position: fixed;
  inset: 0 0 auto 0;
  height: 2px;
  z-index: 100;
  pointer-events: none;
  overflow: hidden;
}
.cc-progress span {
  display: block;
  height: 100%;
  width: 100%;
  transform-origin: left center;
  background: var(--cc-accent);
  transition: transform 0.08s linear;
}
</style>
