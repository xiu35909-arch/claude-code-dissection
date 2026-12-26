import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { site, sidebarGroups, nav } from '../../book-meta.mjs'

const base = site.base
const siteUrl = site.pagesUrl
const repoUrl = site.repoUrl

export default withMermaid(
  defineConfig({
    title: site.title,
    titleTemplate: `:title · ${site.title}`,
    description: site.description,
    lang: 'zh-CN',
    base,
    lastUpdated: true,

    head: [
      ['meta', { name: 'author', content: `${site.author}（${site.owner}）` }],
      ['meta', { name: 'theme-color', content: '#faf7f2', media: '(prefers-color-scheme: light)' }],
      ['meta', { name: 'theme-color', content: '#161412', media: '(prefers-color-scheme: dark)' }],
      ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}images/favicon.svg` }],
      ['link', { rel: 'apple-touch-icon', href: `${base}images/logo.svg` }],
      ['meta', { property: 'og:type', content: 'website' }],
      ['meta', { property: 'og:site_name', content: site.title }],
      ['meta', { property: 'og:locale', content: 'zh_CN' }],
      ['meta', { property: 'og:image', content: `${siteUrl}/images/og-image.png` }],
      ['meta', { property: 'og:image:width', content: '2400' }],
      ['meta', { property: 'og:image:height', content: '1260' }],
      ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
      ['meta', { name: 'twitter:image', content: `${siteUrl}/images/og-image.png` }],
    ],

    sitemap: {
      hostname: `${siteUrl}/`,
    },

    transformHead({ pageData }) {
      const rel = pageData.relativePath || 'index.md'
      const clean = rel.replace(/index\.md$/, '').replace(/\.md$/, '')
      const url = `${siteUrl}/${clean}`
      const isHome = clean === ''
      const title = isHome
        ? `${site.title} · ${site.tagline}`
        : `${pageData.title || site.title} · ${site.title}`
      const desc =
        (pageData.frontmatter && pageData.frontmatter.description) || site.description
      return [
        ['link', { rel: 'canonical', href: url }],
        ['meta', { property: 'og:title', content: title }],
        ['meta', { property: 'og:description', content: desc }],
        ['meta', { property: 'og:url', content: url }],
        ['meta', { name: 'twitter:title', content: title }],
        ['meta', { name: 'twitter:description', content: desc }],
      ]
    },

    themeConfig: {
      logo: {
        light: '/images/logo.svg',
        dark: '/images/logo-dark.svg',
        alt: '拆解 Claude Code',
      },
      siteTitle: site.title,

      nav,

      sidebar: sidebarGroups,

      outline: {
        level: [2, 3],
        label: '本页目录',
      },

      socialLinks: [{ icon: 'github', link: repoUrl }],

      editLink: {
        pattern: `${repoUrl}/edit/main/docs/:path`,
        text: '在 GitHub 上改进此页',
      },

      lastUpdated: {
        text: '最后更新于',
      },

      docFooter: {
        prev: '上一页',
        next: '下一页',
      },

      darkModeSwitchLabel: '外观',
      lightModeSwitchTitle: '切换到浅色模式',
      darkModeSwitchTitle: '切换到深色模式',
      sidebarMenuLabel: '目录',
      returnToTopLabel: '回到顶部',

      notFound: {
        title: '这一页不在胶片里',
        quote:
          '可能是章节改过名，或者链接抄丢了一个字符。回到首页，或者从左侧目录重新入场吧。',
        linkLabel: '回到首页',
        linkText: '回到首页',
      },

      search: {
        provider: 'local',
        options: {
          translations: {
            button: { buttonText: '搜索全书', buttonAriaLabel: '搜索全书' },
            modal: {
              noResultsText: '没有找到相关内容',
              resetButtonTitle: '清除搜索',
              footer: {
                selectText: '选择',
                navigateText: '切换',
                closeText: '关闭',
              },
            },
          },
        },
      },

      footer: {
        message:
          '非 Anthropic 官方出版物 · 基于公开资料与社区对 v2.1.88 快照的整理，内容按「原样」提供',
        copyright: `本版修订与维护 · ${site.author}（${site.owner}）· MIT License`,
      },
    },

    mermaid: {
      theme: 'base',
      themeVariables: {
        fontFamily:
          'ui-sans-serif, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
        fontSize: '14px',
        primaryColor: '#f7e8e0',
        primaryBorderColor: '#c15f3c',
        primaryTextColor: '#2b211c',
        lineColor: '#9b8779',
        secondaryColor: '#f1ece4',
        secondaryBorderColor: '#b9a79c',
        tertiaryColor: '#fbf8f3',
        tertiaryBorderColor: '#d8cabe',
        noteBkgColor: '#fdf2d8',
        noteBorderColor: '#d4a54a',
        noteTextColor: '#3b2f18',
        clusterBkg: '#f7f2eb',
        clusterBorder: '#d8cabe',
      },
    },
    mermaidPlugin: {
      class: 'mermaid',
    },
  })
)
