// Sample person and sample companies. All invented.
(() => {
const day = n => new Date(Date.now() - n * 864e5).toISOString();
const R = (a,b,c,d,e) => ({ cv_match:{score:a,reasoning:'Six years running delivery teams matches the core of the role.',evidence:['Ran a 14 person launch team across two cities','Cut order errors by 38% in one year'],gaps:['No direct work with SQL','Has not owned a budget above $2M']}, north_star:{score:b,reasoning:'A step from running projects to owning a product.'}, comp:{score:c,reasoning:'The posted range sits just above your target.'}, culture:{score:d,reasoning:'Small teams, written decisions, hybrid week.'}, red_flags:{score:e,reasoning:'The team size is not stated. Nothing else stands out.'} });
const jd = { yearsExperienceRequired: 5, keyRequirements:['Own the roadmap for the store operations product','Turn messy field problems into clear product decisions','Work with engineers and store teams every week'], technicalSkills:['SQL','Product analytics','Figma'], softSkills:['Clear writing','Calm under pressure'], keywords:['roadmap','store operations','discovery','stakeholder management','experimentation'], redFlags:['Team size not stated'] };
let n = 0;
const job = (company, role, location, status, score, age, nextAction, bucket='Product', x={}) => ({ id:'j'+(++n)+company.toLowerCase().replace(/\W/g,''), slug:company.toLowerCase().replace(/\W+/g,'-')+'-'+n, company, role, location, remote:n%4===0, status, score, bucket, bucketName:bucket, sector:'Retail technology', seniority:'senior', sourceUrl:'https://example.com/jobs/'+n, capturedAt:day(age).slice(0,10), jdRaw:'We are looking for a product manager to own store operations.', jdParsed:jd, afScore:{ archetype:{primary:'Operations to product',secondary:'Builder'}, scores:R(4,5,4,4,score>7?4:2), global:Math.round(score*5)/10, recommendation:'apply', legitimacy:{tier:'high_confidence',signals:[{signal:'Posting age',finding:'Posted 4 days ago',weight:'positive'}]} }, nextAction, contacts:[], interviews:[], reminders:[], resumeVersions:[], notes:'', emailEvents:[], createdAt:day(age), updatedAt:day(age), ...x });
const apps = [
  job('Tidewater','Product Manager, Store Operations','Singapore','offer',8.9,41,'Reply to the offer by Friday'),
  job('Lantern Foods','Senior Product Manager','London','interview',9.1,24,'Prepare the case for Tuesday','Product',{ interviews:[{id:'i1',round:'case_round',scheduledAt:day(-5).slice(0,10),format:'video',contact:'Priya Menon',interviewerTitle:'Head of Product',outcome:'pending',notes:'45 minutes. Bring one example with numbers.',createdAt:day(3)}], contacts:['Priya Menon, Head of Product'], notes:'They care about how stores really use the tool.' }),
  job('Pinebridge','Chief of Staff','Dubai','interview',7.6,30,'Send thank-you note','Chief of Staff'),
  job('Kitewell','Product Lead, Logistics','Bengaluru','applied',8.2,9,'Follow up with the recruiter'),
  job('Oakline','Operations Product Manager','Remote','applied',7.1,12,''),
  job('Harbor & Vale','Strategy Manager','Mumbai','applied',6.4,16,'','Strategy'),
  job('Fernway','Product Manager, Marketplace','Berlin','reviewed',8.7,3,'Tailor the resume and apply'),
  job('Brightmoor','Group Product Manager','London','reviewed',6.8,5,'Reach out to the hiring manager'),
  job('Solstice Labs','AI Product Manager','Remote','sourced',7.9,1,'Review JD, decide'),
  job('Corvane','Programme Manager','Delhi','sourced',5.9,2,'Likely skip','Operations'),
  job('Mistral Bay','Product Operations Lead','Lisbon','sourced',7.2,1,'Review JD, decide'),
  job('Quillon','Senior Associate, Strategy','Dubai','sourced',5.1,4,'Likely skip','Strategy'),
  job('Marlowe','Product Manager','New York','rejected',6.6,52,''),
  job('Densen','Head of Delivery','Pune','rejected',5.4,60,''),
];
const profile = { name:'Asha Nair', headline:'Operations lead moving into product. Six years of making stores, warehouses and apps work together.', email:'asha@example.com', phone:'+00 0000 000000', location:'Bengaluru, India', locationsOpenTo:'London, Singapore, Remote', linkedin:'example.com/asha', github:'', portfolio:'example.com', yearsOfExperience:'6', roleType:'operations',
  experience:[{id:'e1',company:'Greenbasket',role:'Operations Lead',tenure:'2022 to today',location:'Bengaluru',current:true,bullets:'Ran the launch of 22 dark stores with a team of 14\nCut wrong orders by 38% in one year with a new packing screen\nWrote the brief for the picker app that 900 people now use'},{id:'e2',company:'Northline Freight',role:'Operations Associate',tenure:'2019 to 2022',location:'Chennai',current:false,bullets:'Planned routes for 60 trucks a day\nBuilt the first live delay board in a spreadsheet'}],
  education:[{id:'d1',institution:'City Engineering College',degree:'B.E.',field:'Industrial Engineering',years:'2015 to 2019',gpa:'8.1 / 10',achievements:'Led the student logistics club'}],
  skills:{Operations:'Launch planning, Team leadership, Process design',Product:'User interviews, Writing briefs, Prioritisation',Tools:'Excel, Figma, Notion'},
  projects:[{id:'p1',name:'Picker app',description:'A phone app that shows a picker the shortest path through the store.',stack:'Figma, React',outcomes:'Used by 900 people',repoUrl:''},{id:'p2',name:'Delay board',description:'A live board of late trucks and why they are late.',stack:'Excel',outcomes:'Read every morning by 5 cities',repoUrl:''}],
  publications:[], certifications:[{id:'c1',name:'Product Discovery',issuer:'Example Academy',date:'2025',relevance:'Product'}], voiceNotes:'Short sentences. Real numbers. Never use: synergy, passionate about.', createdAt:day(60), updatedAt:day(2) };
const step=(i,a,r,w)=>({step:i,action:a,resource:r,weeks:w});
const plan = { result:{ recommendedFocus:'Learn enough SQL to answer your own questions, then use it on the picker app data. Nine of your saved jobs ask for it.', topStrengths:['Launching with real teams in real places','Turning field problems into clear briefs'], topGaps:['SQL','Running experiments','Owning a budget'], trackedSkills:[
  {name:'SQL',category:'Technical',currentLevel:'novice',targetLevel:'intermediate',demandFromJDs:9,evidence:[],progressPercent:10,nextMilestone:'Answer three questions about your own order data',estimatedWeeks:6,priority:'critical',learningPath:[step(1,'Finish a beginner course','Any free SQL course',2),step(2,'Load last month of orders into a small database','Your own data',1),step(3,'Answer three questions the team really has','Your own data',3)]},
  {name:'Experimentation',category:'Product',currentLevel:'novice',targetLevel:'intermediate',demandFromJDs:6,evidence:[{source:'Greenbasket',description:'Tried two packing screens in two stores and kept the better one'}],progressPercent:30,nextMilestone:'Write up one test with a clear result',estimatedWeeks:4,priority:'high',learningPath:[step(1,'Write up the packing screen test','One page',1),step(2,'Plan a second test with a control store','One page',3)]},
  {name:'User interviews',category:'Product',currentLevel:'advanced',targetLevel:'expert',demandFromJDs:5,evidence:[{source:'Picker app',description:'Spoke to 30 pickers before the first screen was drawn'}],progressPercent:75,nextMilestone:'Teach the method to one other team',estimatedWeeks:3,priority:'medium',learningPath:[step(1,'Write the method down','One page',1)]}] }, generatedAt:day(2) };
const contacts=[{id:'k1',name:'Priya Menon',title:'Head of Product',company:'Lantern Foods',role:'hiring_manager',email:'priya@example.com',linkedinUrl:'https://example.com/priya',location:'London',source:'manual',notes:'Met at the grocery tech meetup.',applicationSlugs:[],tags:[],createdAt:day(9),updatedAt:day(9),lastContactedAt:day(3)},{id:'k2',name:'Tom Adeyemi',title:'Operations Director',company:'Kitewell',role:'referral_candidate',email:'',linkedinUrl:'https://example.com/tom',location:'Bengaluru',source:'exa',notes:'Worked with you at Northline Freight.',applicationSlugs:[],tags:[],createdAt:day(6),updatedAt:day(6)}];
const notifs=[{id:'n1',type:'pending_outreach',title:'Email Priya at Lantern Foods',body:'A short thank you after the first call.',generatedContent:'Hi Priya,\n\nThank you for the time today. The part about stores that do not trust the stock count is the problem I would most like to work on.\n\nAsha',contactEmail:'priya@example.com',applicationSlug:apps[1].slug,createdAt:day(1),dismissed:false}];
const J={ '/api/auth/me':{user:{email:'asha@example.com',isAdmin:false}},
 '/api/fetch-url':{text:'Fernway. Product Manager, Marketplace. Berlin. Own the seller side of a grocery marketplace.'},
 '/api/parse-jd':{company:'Willowmere',role:'Product Manager, Fresh Food',location:'Amsterdam',sector:'Grocery',seniority:'senior',remote:false},
 '/api/extract-jd':{text:'Text from a photo'}, '/api/extract-pdf':{text:'Text from a PDF'}, '/api/extract-resume':{text:'Asha Nair, operations lead'},
 '/api/score':{totalScore:8.6,bucket:'Product',bucketName:'Product',global:4.3,recommendation:'apply',recommendationLabel:'Worth applying',archetype:{primary:'Operations to product'},scores:R(4,5,4,4,4),legitimacy:apps[0].afScore.legitimacy,parsed:jd},
 '/api/nl-update':{summary:'Second round booked with Priya Menon for Tuesday.',statusChange:true,newStatus:'interview',interview:{round:'second_round',scheduledAt:day(-12).slice(0,10),format:'video',contact:'Priya Menon'},contact:{name:'Priya Menon',title:'Head of Product'},reminderDays:3,noteToAppend:'Second round on Tuesday with Priya.'},
 '/api/skill-builder':{data:plan.result}, '/api/research-company':{context:'',summary:''},
 '/api/contacts/search':{contacts:[{name:'Lena Fischer',title:'Director of Product',company:'Fernway',linkedinUrl:'https://example.com/lena',email:'lena@example.com',location:'Berlin',source:'exa',confidence:'high',snippet:'Leads the marketplace team.'}]},
 '/api/scan/jobs':{jobs:[{title:'Product Manager, Fresh',company:'Willowmere',location:'Amsterdam',url:'https://example.com/a',snippet:'Own fresh food.',relevance:84,source:'greenhouse'},{title:'Operations Lead',company:'Parcelo',location:'Dubai',url:'https://example.com/b',relevance:52,source:'exa'}],counts:{beforeFiltering:9}},
 '/api/companies/discover':{companies:[{name:'Willowmere',region:['europe'],sector:'ecommerce',careersUrl:'https://example.com/careers',rationale:'Grocery, and hiring people from operations into product.',seniorityFit:'Senior'}]},
 '/api/generate-form-answers':{qa:[{question:'Why do you want to work here?',answer:'Because the hardest part of grocery is the last ten metres, and you work on it.'}]},
 '/api/refine-form-answers':{qa:[{question:'Why do you want to work here?',answer:'You work on the last ten metres. So do I.'}]},
 '/api/enrich-profile':{suggestions:[{type:'skill',description:'New skill',value:'Case interviews',category:'Product'}]}, '/api/send/email':{ok:true,id:'x'} };
const resume='ASHA NAIR\nBengaluru, India\n\nSUMMARY\nOperations lead moving into product. Six years of making stores, warehouses and apps work together.\n\nEXPERIENCE\nGreenbasket, Operations Lead, 2022 to today\n- Wrote the brief for the picker app that 900 people now use\n- Cut wrong orders by 38% in one year with a new packing screen\n- Ran the launch of 22 dark stores with a team of 14\n\nNorthline Freight, Operations Associate, 2019 to 2022\n- Built the first live delay board, read every morning by 5 cities';
const gap={overallReadiness:78,headline:'You can do this job. SQL is the one real gap.',strongMatches:[{skill:'Field discovery',evidence:'Spoke to 30 pickers before drawing a screen'}],partialMatches:[{skill:'Experimentation',gap:'No written test plan',suggestion:'Write up the packing screen test'}],missingSkills:[{skill:'SQL',suggestion:'Two weeks of practice on your own order data',priority:'high'}]};
const letters = {
  'cover-letter': 'Dear hiring team,\n\nMost stock counts are wrong by lunchtime. I have spent six years finding out why, in 22 stores, with the people who do the counting.\n\nAt Greenbasket I wrote the brief for the picker app that 900 people now use. Wrong orders fell by 38% in one year. I did not write the code. I sat with 30 pickers before anybody drew a screen.\n\nYou ask for someone who can turn messy field problems into clear product decisions. That is the work I know. I have not used SQL at work yet, and I am learning it now.\n\nAsha Nair',
  'executive-summary': 'Asha Nair turns store problems into products people use. Six years in operations, 22 store launches, and a picker app used by 900 people. Wrong orders fell by 38% in one year. She is now moving into product full time.',
  'problem-solver': 'THE PROBLEM\nStores do not trust the stock count, so they keep their own on paper.\n\nWHAT I WOULD DO FIRST\n- Week 1: count one shelf with the team, in three stores\n- Week 2: compare the paper list with the system, and find the first point where they differ\n- Week 3: fix that one point in one store, and measure it\n\nWHY ME\nI did this at Greenbasket. Wrong orders fell by 38% in one year.',
  'outreach-hm': 'Hi,\n\nI saw the opening on your team. The part about messy field problems is the work I have done for six years.\n\nAt Greenbasket I wrote the brief for a picker app that 900 people now use. Could we talk for 20 minutes next week?\n\nAsha',
  'linkedin-dm': 'Hi, I spent six years running store launches and wrote the brief for a picker app that 900 people use. I would love to hear how your team works with stores. Could I ask you two questions?',
  'ceo-cold-email': 'Hi,\n\nMost stock counts are wrong by lunchtime. I found out why in 22 stores, and helped cut wrong orders by 38% in one year.\n\nI would like to do the same for you. Is there 15 minutes this week?\n\nAsha',
};
const files = {
  'master-cv.md': '# Asha Nair\n\n' + resume, 'voice-samples.md': '# How I write\n\nShort sentences. Real numbers.\n\n> We counted one shelf three times and got three answers.',
  'github-projects.md': '# Things I built\n\n- Picker app, used by 900 people\n- Delay board, read every morning by 5 cities', 'certifications.md': '# Certifications\n\n- Product Discovery, Example Academy, 2025',
  'publications.md': '# Publications\n\nNone yet.', 'website-content.md': '# My site\n\nI make stores, warehouses and apps work together.' };
const shorter = (b) => { const t = b.currentContent || b.existingContent || b.content || resume; const p = t.split('\n\n'); return p.length > 3 ? p.filter((_, i) => i !== p.length - 2).join('\n\n') : t; };

// Runs in the browser before the app starts. Fills it with the sample person once, then answers every call the app makes
// to its server from the samples above. Nothing leaves the page.
if (typeof window !== 'undefined') {
  const root = window.__DEMO_ROOT || '', ls = localStorage;
  if (/index\.html$/.test(location.pathname)) history.replaceState(null, '', location.pathname.replace(/index\.html$/, '') + location.search);
  if (!ls.getItem('careeros_demo')) {
    const seed = { careeros_apps: apps, careeros_profile: profile, careeros_skill_plan: plan, careeros_contacts: contacts, careeros_notifications: notifs, careeros_integration_settings: { exaApiKey: 'sample', resendApiKey: 'sample', senderEmail: 'asha@example.com', senderName: 'Asha' } };
    for (const k in seed) ls.setItem(k, JSON.stringify(seed[k])); ls.setItem('careeros_demo', '1'); if (!ls.getItem('careeros-theme')) ls.setItem('careeros-theme', 'light');
  }
  const real = window.fetch.bind(window), wait = (ms) => new Promise((f) => setTimeout(f, ms));
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url || input, location.href), i = url.pathname.indexOf('/api/');
    if (i < 0) return real(input, init);
    const path = url.pathname.slice(i).replace(/\/$/, ''); let b = {}; try { b = JSON.parse(init.body); } catch {}
    await wait(path.startsWith('/api/auth') ? 0 : 900);
    let out = J[path] || { ok: true };
    if (path === '/api/persona') out = { content: files[url.searchParams.get('file')] || '# Sample file' };
    if (path === '/api/generate') { const a = b.action || b.type || ''; out = a === 'skill-gap' ? { data: gap } : { content: a === 'refine' ? shorter(b) : letters[a] || resume }; }
    return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
if (typeof module !== 'undefined') module.exports = { apps, profile, plan, contacts, notifs, J, resume, gap, letters, files };
})();
