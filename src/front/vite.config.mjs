import {resolve} from 'node:path'
export default {build:{outDir:'dist',emptyOutDir:false,rollupOptions:{input:['nautique.html','statut/index.html','sources/index.html','rendus/index.html'].map(path=>resolve(path))}}}
