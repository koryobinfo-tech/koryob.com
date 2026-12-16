import { defineConfig } from 'vite';
const backend = process.env.BURGER_DEV_API_URL || 'http://127.0.0.1:5001';
export default defineConfig({base:'./',server:{host:'0.0.0.0',fs:{allow:['..']},proxy:{'/api':{target:backend,changeOrigin:true},'/health':{target:backend,changeOrigin:true}}},build:{target:'chrome80'}});
