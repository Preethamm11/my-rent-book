import {defineConfig} from 'vite';import react from '@vitejs/plugin-react';import {VitePWA} from 'vite-plugin-pwa';
export default defineConfig({plugins:[react(),VitePWA({registerType:'prompt',includeAssets:['icon.svg','apple-touch-icon.png','favicon-32.png'],
manifest:{name:'My Rent Book',short_name:'Rent Book',start_url:'/',display:'standalone',background_color:'#FAF7F2',theme_color:'#2f855a',
icons:[{src:'icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'icon-512-rounded.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'icon-192.png',sizes:'192x192',type:'image/png',purpose:'maskable'},{src:'icon-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]},
workbox:{globPatterns:['**/*.{js,css,html,svg,png}'],globIgnores:['splash/**'],navigateFallback:'/index.html'}})]});
