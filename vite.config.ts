import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/[/\\]node_modules[/\\]three[/\\]build[/\\]three\.core\.js$/.test(id))
            return 'three-core'
          if (/[/\\]node_modules[/\\]three[/\\]examples[/\\]/.test(id)) return 'three-addons'
          if (/[/\\]node_modules[/\\]three-mesh-bvh[/\\]/.test(id)) return 'three-bvh'
          if (/[/\\]node_modules[/\\]three[/\\]/.test(id)) return 'three'
        },
      },
    },
  },
})
