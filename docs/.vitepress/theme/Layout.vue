<script setup lang="ts">
import DefaultTheme from 'vitepress/theme'
import HomeHero from './components/HomeHero.vue'
import HomeSections from './components/HomeSections.vue'
import ReadingProgress from './components/ReadingProgress.vue'

const { Layout } = DefaultTheme
</script>

<template>
  <Layout>
    <template #layout-top>
      <ReadingProgress />
    </template>
    <template #home-hero-before>
      <HomeHero />
    </template>
    <template #home-features-after>
      <HomeSections />
    </template>
  </Layout>
</template>
