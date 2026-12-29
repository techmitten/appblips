import {chromium} from '@playwright/test';
const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1280,height:800}});
await p.addInitScript(()=>{localStorage.setItem('orion-legal-agreement',JSON.stringify({terms:'2099-01-01',privacy:'2099-01-01',agreedAt:new Date().toISOString()}));localStorage.setItem('appblips-web-provider',JSON.stringify({enabled:false,onboardingComplete:true}))});
await p.goto('http://127.0.0.1:5175'); await p.getByRole('button',{name:'Start the tour'}).click(); await p.getByRole('button',{name:/Go to step 9/}).click(); await p.waitForTimeout(4000);
await p.screenshot({path:'/tmp/claude-1000/-home-techray-projects-appblips/ebdc4eb5-eafa-4358-99b8-bcdd0f628124/scratchpad/last.png'}); await b.close();
