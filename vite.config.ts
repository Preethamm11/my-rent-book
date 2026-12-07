import {defineConfig} from 'vite';import react from '@vitejs/plugin-react';import {VitePWA} from 'vite-plugin-pwa';
export default defineConfig({plugins:[react(),VitePWA({registerType:'prompt',includeAssets:['icon.svg'],
manifest:{name:'My Rent Book',short_name:'Rent Book',start_url:'/',display:'standalone',background_color:'#FAF7F2',theme_color:'#2f855a',
icons:[{src:'icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any maskable'}]},
workbox:{globPatterns:['**/*.{js,css,html,svg}'],navigateFallback:'/index.html'}})]});
