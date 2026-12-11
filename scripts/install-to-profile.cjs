const fs=require('fs'), path=require('path')
const profile='C:/Users/devin/.dsh/profiles/desktop'
const src="C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao"
const dest=path.join(profile,'.local-packages','dsh-connect-doubao')
fs.mkdirSync(path.dirname(dest),{recursive:true})
fs.rmSync(dest,{recursive:true,force:true})
fs.cpSync(src,dest,{recursive:true,filter:(p)=>!p.includes('node_modules')&&!p.endsWith('.mjs')&&!p.endsWith('.cjs')})
const link=path.join(profile,'node_modules','dsh-connect-doubao')
try{fs.rmSync(link,{recursive:true,force:true})}catch{}
fs.symlinkSync(dest,link,'junction')
console.log('installed', fs.existsSync(path.join(link,'lib','index.js')))
