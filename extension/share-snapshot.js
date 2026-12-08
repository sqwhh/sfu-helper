/* Local-only, allowlisted data -> mySchedule-style PNG. No page capture or network. */
(function (root) {
  'use strict';
  if (root.SFUShareSnapshot) return;
  const COLORS = ['#a5d6a7', '#ef9a9a', '#fff59d', '#ce93d8', '#90caf9'];
  const SCORE_COLORS = {green:'#2f9e44', yellow:'#c9a227', orange:'#dd7f24', 'soft-red':'#cf5f5f', red:'#b4232a', unknown:'#8a8a8a'};
  const INSTRUCTOR_LINE_HEIGHT = 18;
  const POINTS = {'A+':4.33,A:4,'A-':3.67,'B+':3.33,B:3,'B-':2.67,'C+':2.33,C:2,'C-':1.67,D:1,F:0};
  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const text = node => clean(node?.textContent);
  const code = value => clean(value).match(/\b([A-Z]{2,5})[\s._-]*(\d{3}[A-Z]?)(?!\d)/i)?.slice(1).join(' ').toUpperCase() || '';
  const number = value => value !== null && value !== undefined && clean(value) !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  const fmt = value => value === null || value === undefined ? '—' : String(value);
  const pair = node => {
    const match = text(node).match(/(\d[\d,]*)\s*\/\s*(\d[\d,]*)/);
    return match ? {count:Number(match[1].replace(/,/g,'')), capacity:Number(match[2].replace(/,/g,''))} : {count:null,capacity:null};
  };
  function readSeats(row) {
    const full = Array.from(row.querySelectorAll('[title], .fullText'))
      .map(node => node.matches('.fullText') ? node.parentElement : node)
      .find(node => /^Seats:\s*Full$/i.test(text(node)));
    const match = clean(full?.getAttribute('title')).match(/^All (\d[\d,]*) seats? (?:are|is) taken\.?$/i);
    const capacity = number(match?.[1].replace(/,/g, ''));
    const seats = capacity === null ? pair(row.querySelector('.seatText,.seatTextNoColor')) : {count:capacity,capacity};
    return {seats,seatsFull:Boolean(full)};
  }
  function seatLabel({seats,seatsFull}) {
    const counts = `${fmt(seats.count)} / ${fmt(seats.capacity)}`;
    if (!seatsFull) return counts;
    return seats.capacity === null ? 'Full' : `Full (${counts})`;
  }
  function status(value) {
    const raw = clean(value);
    if (/wait\s*list/i.test(raw)) return {status:'Wait Listed', position:number(raw.match(/\bpos(?:ition)?\s*:?\s*(\d+)/i)?.[1])};
    if (/\benrolled\b/i.test(raw) && !/not\s+enrolled/i.test(raw)) return {status:'Enrolled',position:null};
    if (/drop|cancel/i.test(raw)) return {status:'Dropped',position:null};
    return {status:'Planned',position:null};
  }
  function lines(node) {
    if (!node) return [];
    const clone = node.cloneNode(true);
    clone.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
    clone.querySelectorAll('[data-sfu-helper-ui],button,script,style').forEach(n => n.remove());
    return clone.textContent.split(/\n/).map(clean).filter(Boolean);
  }
  function readInstructors(row) {
    const professors = Array.from(row.querySelectorAll('.sfu-rmp-prof-wrapper'), professor => {
      const ratingNode = professor.querySelector('.sfu-rmp-rating-badge:not(.loading):not(.missing)');
      const scoreNode = professor.querySelector('.sfu-rmp-score-pill[data-sfu-rmp-score-state="ready"]');
      const rating = text(ratingNode);
      const score = text(scoreNode);
      const badges = [];
      if (/★\s*[\d?]/.test(rating)) badges.push({label:rating, color:'#111111'});
      if (/^\d{1,3}$/.test(score) && Number(score) <= 100) {
        const scoreClass = Object.keys(SCORE_COLORS).find(color => scoreNode.classList.contains(color)) || 'unknown';
        badges.push({label:score, color:SCORE_COLORS[scoreClass]});
      }
      return {name:text(professor.querySelector('.sfu-rmp-name')), badges};
    }).filter(professor => professor.name);
    if (professors.length) return professors;
    const name = clean(row.querySelector('[data-sfu-rmp-original-text]')?.getAttribute('data-sfu-rmp-original-text')) ||
      text(row.querySelector('[title^="Instructor"], .sfu-rmp-name'));
    return name ? [{name,badges:[]}] : [];
  }
  function layoutInstructors(section, width, size, ctx, font, wrap) {
    const instructors = section.instructors ?? [{name:section.instructor,badges:[]}];
    return instructors.flatMap(({name,badges}) => {
      const rows = wrap(name,width,size).map(line => ({line,pills:[],pillOffset:0}));
      if (!rows.length || !badges.length) return rows;
      const last = rows.at(-1);
      const pillOffset = Math.ceil(ctx.measureText(last.line).width)+6;
      font(9,true);
      let pillEnd = 0;
      const pills = badges.map(badge => {
        const textWidth = ctx.measureText(badge.label).width;
        const pillWidth = Math.max(16,Math.ceil(textWidth)+8);
        const pill = {...badge,x:pillEnd,width:pillWidth,textInset:(pillWidth-textWidth)/2};
        pillEnd += pillWidth+4;
        return pill;
      });
      if (pillOffset+pillEnd-4 <= width) Object.assign(last,{pills,pillOffset});
      else rows.push({line:'',pills,pillOffset:0});
      return rows;
    });
  }
  function drawInstructors(rows, x, y, size, round, label) {
    rows.forEach(({line,pillOffset,pills},index) => {
      const top = y+index*INSTRUCTOR_LINE_HEIGHT;
      if (line) label(line,x,top+2,size,false,'#394353');
      for (const pill of pills) {
        const left = x+pillOffset+pill.x;
        round(left,top+1,pill.width,13,6.5,pill.color+'32');
        label(pill.label,left+pill.textInset,top+3,9,true,'#566171');
      }
    });
  }
  function roomSummaries(course) {
    return [...new Set(course.sections.filter(section => section.room).map(section => {
      const rooms = section.room.split(' · ').filter(room => !isDatedMeeting(room));
      const labels = [...new Set(rooms.map(roomCode))];
      return labels.length ? [section.section, 'Room: ' + labels.join(' / ')].filter(Boolean).join(' · ') : '';
    }).filter(Boolean))];
  }
  const MONTH_DAY = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\b/gi;
  function isDatedMeeting(line) {
    if (/^\s*Exam\b/i.test(line)) return true;
    const prefix = line.split(/\d{1,2}:\d{2}/, 1)[0];
    return [...prefix.matchAll(MONTH_DAY)].length === 1;
  }
  function roomCode(line) {
    return line.match(/\s[-–]\s([A-Z0-9_ .-]+)$/i)?.[1] || line;
  }
  function datedSummaries(course) {
    const located = course.sections.flatMap(section => section.room.split(' · ').filter(isDatedMeeting));
    const key = line => line.replace(/^Exam:\s*/i, '');
    const result = new Map();
    for (const line of course.times.filter(isDatedMeeting)) {
      result.set(key(line), /^Exam:/i.test(line) ? line : 'One-time: ' + line);
    }
    for (const line of located) {
      const time = line.match(/^.*?\d{1,2}:\d{2}\s*(?:AM|PM)?\s*(?:to|[-–])\s*\d{1,2}:\d{2}\s*(?:AM|PM)?/i)?.[0]?.trim();
      if (!time) continue;
      const place = line.slice(time.length).trim();
      result.set(key(time), [/^Exam:/i.test(time) ? time : 'One-time: ' + time, roomCode(place)].filter(Boolean).join(' · '));
    }
    return [...result.values()];
  }
  function readCourse(box) {
    const legend = box.querySelector('.legend_table.computer-only') || box;
    const header = legend.querySelector('.course_header');
    const heading = header?.querySelector('.course_title')?.cloneNode(true);
    heading?.querySelectorAll('button,[data-sfu-helper-ui]').forEach(n=>n.remove());
    const course = code(text(heading));
    if (!course) return null;
    const titleNode = header?.querySelector('.mobileNUmber')?.parentElement;
    let title = '';
    if (titleNode) { const clone = titleNode.cloneNode(true); clone.querySelectorAll('.mobileNUmber').forEach(n=>n.remove()); title=text(clone); }
    const rows = Array.from(legend.querySelectorAll('.selection_row'));
    const checked = rows.filter(n=>n.querySelector('.legendSelect.is-checked, input:checked'));
    // An ambiguous alternative is never presented as the selected/enrolled class.
    const selected = checked.length ? checked : rows.length === 1 ? rows : [];
    const sections = [], seen = new Set();
    selected.forEach(row => row.querySelectorAll('.type_block').forEach(marker => {
      const tr = marker.closest('tr');
      if (!tr) return;
      const classNumber = text(tr.querySelector('.crn_value'));
      const section = text(marker);
      const key = `${section}:${classNumber}`;
      if (seen.has(key)) return;
      seen.add(key);
      sections.push({section,classNumber,
        ...status(text(tr.querySelector('.course_state'))),
        ...readSeats(tr),
        waitlist:pair(tr.querySelector('.waitText,.waitTextNoColor')),
        campus:text(tr.querySelector('.campus_block')),
        method:text(tr.querySelector('.instructional_method_block')),
        room:lines(tr.querySelector('.location_block')).join(' · '),
        instructors:readInstructors(tr),
        units:number(text(tr.querySelector('.credits_block')).match(/([\d.]+)\s*Units/i)?.[1])
      });
    }));
    const colorIndex = Number(header?.className.match(/\bbc(\d+)\b/)?.[1] || 1) - 1;
    return {course,title,times:lines(header?.querySelector('[id="hoursInLegend"]')),sections,
      units:sections.find(s=>s.units !== null)?.units ?? null,
      color:COLORS[((colorIndex % COLORS.length) + COLORS.length) % COLORS.length]};
  }
  function courseStatus(course) {
    if (course.sections.some(s=>s.status === 'Wait Listed')) return 'Wait Listed';
    if (course.sections.length && course.sections.every(s=>s.status === 'Enrolled')) return 'Enrolled';
    return 'Planned';
  }
  const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  function readMeetings(courses, doc) {
    const events=[],unparsed=[],seen=new Set();
    const clock=(hour,minute,period)=>{
      let h=Number(hour),m=Number(minute);
      if(m>59 || (period ? h<1 || h>12 : h>23))return null;
      if(period)h=h%12+(/^p/i.test(period)?12:0);
      return h*60+m;
    };
    const headers=Array.from(doc.querySelectorAll('.timetable .header td')).map(n=>text(n).match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i)?.[0]);
    const nativeDays=headers.filter(Boolean).map(d=>DAYS.find(n=>n.toLowerCase()===d.toLowerCase()));
    const native=[];
    doc.querySelectorAll('.timetable .weekTimes .time_block').forEach(n=>{
      const caption=lines(n.querySelector('.nonmobile') || n),course=code(caption.join(' '));
      const dayIndex=Math.floor((parseFloat(n.style.left)||0)*(nativeDays.length||5)/100+.0001);
      const section=caption.join(' ').match(/\b(LEC|TUT|LAB|SEM|STU|PRA|CLN)\b/)?.[1] || '';
      if(course && nativeDays[dayIndex])native.push({course,day:DAYS.indexOf(nativeDays[dayIndex]),section,top:parseFloat(n.style.top)||0});
    });
    for(const c of courses)for(const raw of c.times){
      if(isDatedMeeting(raw))continue;
      const matches=[...raw.matchAll(/\b(\d{1,2}):(\d{2})\s*(AM|PM)?\b/gi)];
      const prefix=raw.slice(0,matches[0]?.index ?? 0);
      const days=[...prefix.matchAll(/\b(Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\b/gi)].map(m=>DAYS.findIndex(d=>d.toLowerCase()===m[1].slice(0,3).toLowerCase()));
      if(matches.length!==2 || !days.length){unparsed.push({course:c.course,text:raw});continue;}
      const p0=matches[0][3],p1=matches[1][3];
      let start=clock(matches[0][1],matches[0][2],p0 || p1);
      let end=clock(matches[1][1],matches[1][2],p1 || p0);
      if(start!==null && end!==null && end<=start){
        if(!p0 && p1)start=clock(matches[0][1],matches[0][2],/^p/i.test(p1)?'AM':'PM');
        else if(p0 && !p1)end=clock(matches[1][1],matches[1][2],/^p/i.test(p0)?'AM':'PM');
      }
      if(start===null || end===null || end<=start){unparsed.push({course:c.course,text:raw});continue;}
      for(const day of new Set(days)){
        const key=[c.course,day,start,end].join(':');if(seen.has(key))continue;seen.add(key);
        events.push({course:c.course,color:c.color,day,start,end,section:''});
      }
    }
    // Only associate a native section label when the day/ordering is unambiguous.
    for(const c of courses)for(let day=0;day<7;day++){
      const meetings=events.filter(e=>e.course===c.course && e.day===day).sort((a,b)=>a.start-b.start);
      const blocks=native.filter(e=>e.course===c.course && e.day===day).sort((a,b)=>a.top-b.top);
      if(meetings.length===blocks.length)meetings.forEach((e,i)=>{e.section=blocks[i].section;});
      else if(c.sections.length===1)meetings.forEach(e=>{e.section=c.sections[0].section.match(/^[A-Z]+/)?.[0] || '';});
    }
    return {events,unparsed};
  }
  function enrollmentModel(doc, onlyBox = null, {checkedCoursesOnly = false} = {}) {
    const checkedCourses = checkedCoursesOnly ? new Set(Array.from(
      doc.querySelectorAll('input[type="checkbox"][id^="cnf_toggle_"]:checked'),
      input => code(input.getAttribute('aria-label'))
    )) : null;
    const courses = [], seen = new Set();
    for (const box of onlyBox ? [onlyBox] : doc.querySelectorAll('.course_box')) {
      if (box.closest('[data-sfu-share-ui], [hidden], [aria-hidden="true"]')) continue;
      const item = readCourse(box);
      if (!item || seen.has(item.course) || (checkedCourses && !checkedCourses.has(item.course))) continue;
      seen.add(item.course); courses.push(item);
    }
    if (!courses.length && !checkedCoursesOnly) throw Error('No selected courses are available to share yet.');
    const termText = text(doc.querySelector('.active-term-label')) || text(doc.querySelector('.term_label'));
    const termMatch = termText.match(/(20\d{2})\s*(Spring|Summer|Fall)|(Spring|Summer|Fall)\s*(20\d{2})/i);
    const term = termMatch ? `${termMatch[2] || termMatch[3]} ${termMatch[1] || termMatch[4]}` : 'Selected semester';
    return {kind:'enrollment',term,courses,schedule:readMeetings(courses,doc),createdAt:new Date().toISOString()};
  }
  function gradesModel(term, records, summary = {}) {
    // Never serialize source records: they may acquire personal data in future imports.
    const courses = records.map(r=>({course:code(r.course),units:number(r.credits),
      grade:clean(r.grade).toUpperCase().replace(/−/g,'-'),status:clean(r.status),note:clean(r.shareNote)})).filter(r=>r.course);
    if (!courses.length) throw Error('This semester has no saved courses to share.');
    return {kind:'grades',term:clean(term),courses,gpa:number(summary.gpa),gpaCredits:number(summary.gpaCredits),createdAt:new Date().toISOString()};
  }

  function courseHeaderFill(ctx, top, height, color) {
    const fill = ctx.createLinearGradient(0, top, 0, top + height);
    fill.addColorStop(0, color);
    fill.addColorStop(0.38, color);
    fill.addColorStop(1, '#fff');
    return fill;
  }

  function renderOverviewCanvas(model, doc) {
    const W=1200,SCALE=2,PAD=24,GAP=16,CW=(W-PAD*2-GAP*2)/3,IN=CW-32;
    const canvas=doc.createElement('canvas'),ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Image rendering is unavailable.');
    const font=(size=13,bold=false)=>{ctx.font=`${bold?'600':'400'} ${size}px Arial, Helvetica, sans-serif`;};
    function wrap(value,width,size=12){
      font(size);const out=[];let line='';
      for(const word of String(value || '').split(/\s+/).filter(Boolean)){
        if(ctx.measureText(word).width>width){if(line){out.push(line);line='';}for(const ch of word){if(line && ctx.measureText(line+ch).width>width){out.push(line);line='';}line+=ch;}}
        else if(line && ctx.measureText(line+' '+word).width>width){out.push(line);line=word;}
        else line+=(line?' ':'')+word;
      }
      if(line)out.push(line);return out;
    }
    const clock=(value,period=true)=>{const h=Math.floor(value/60)%24,m=value%60;return `${h%12||12}:${String(m).padStart(2,'0')}${period?(h<12?' AM':' PM'):''}`;};
    const schedule=model.schedule || {events:[],unparsed:[]};
    const prepared=model.courses.map(c=>{
      const title=wrap(c.title,IN,13);
      const sections=c.sections.map(s=>({s,instructors:layoutInstructors(s,IN,11,ctx,font,wrap)}));
      const meetings=schedule.events.filter(e=>e.course===c.course);
      const grouped=new Map();
      for(const e of meetings){const key=[e.section,e.start,e.end].join(':');if(!grouped.has(key))grouped.set(key,{...e,days:[]});grouped.get(key).days.push(DAYS[e.day]);}
      const times=[...grouped.values()].flatMap(e=>wrap(`${e.days.join(', ')} · ${clock(e.start)}–${clock(e.end)}${e.section?' · '+e.section:''}`,IN,11));
      // Preserve the original text when its time cannot be placed on the grid.
      times.push(...schedule.unparsed.filter(e=>e.course===c.course).flatMap(e=>wrap(e.text,IN,11)));
      if(!times.length)times.push('Meeting times not shown');
      times.push(...roomSummaries(c).flatMap(room=>wrap(room,IN,11)));
      times.push(...datedSummaries(c).flatMap(meeting=>wrap(meeting,IN,11)));
      const body=66+title.length*18+sections.reduce((n,p)=>n+85+p.instructors.length*INSTRUCTOR_LINE_HEIGHT,0)+(sections.length?0:44)+22+times.length*15+16;
      return {c,title,sections,times,height:body};
    });
    const rows=[];for(let i=0;i<prepared.length;i+=3){
      const items=prepared.slice(i,i+3),header=66+Math.max(...items.map(p=>p.title.length))*18;
      rows.push({items,header,height:Math.max(...items.map(p=>p.height+header-(66+p.title.length*18)))});
    }
    const cardsEnd=148+rows.reduce((n,row)=>n+row.height+GAP,0);
    const events=schedule.events;
    const days=events.some(e=>e.day>=5)?DAYS:DAYS.slice(0,5);
    const first=events.length?Math.min(8*60,Math.floor(Math.min(...events.map(e=>e.start))/60)*60):8*60;
    const last=events.length?Math.max(first+60,Math.ceil(Math.max(...events.map(e=>e.end))/60)*60):17*60;
    const hourHeight=58,gridHeight=(last-first)/60*hourHeight;
    const scheduleHeight=events.length?gridHeight+106:106;
    const H=cardsEnd+scheduleHeight+106;
    if(H>15000)throw Error('Too many courses for one PNG. Share fewer courses at a time.');
    canvas.width=W*SCALE;canvas.height=H*SCALE;ctx.scale(SCALE,SCALE);ctx.textBaseline='top';
    const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
    const round=(x,y,w,h,r,color)=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=color;ctx.fill();};
    const label=(v,x,y,size=12,bold=false,color='#26313f')=>{font(size,bold);ctx.fillStyle=color;ctx.fillText(String(v),x,y);};
    const right=(v,x,y,size=12,bold=false,color)=>{font(size,bold);label(v,x-ctx.measureText(v).width,y,size,bold,color);};
    const fit=(v,width,size=12)=>{font(size);let s=String(v);while(s && ctx.measureText(s+'…').width>width)s=s.slice(0,-1);return s===String(v)?s:s+'…';};
    rect(0,0,W,H,'#f3f5f8');round(PAD,22,46,30,5,'#a6192e');label('SFU',PAD+7,28,18,true,'#fff');label('mySchedule',82,24,23,false,'#a6192e');
    right(model.term,W-PAD,27,17,true);right('SCHEDULE & COURSE STATISTICS',W-PAD,51,10,true,'#85909f');
    label('MY COURSES',PAD,83,11,true,'#7d8795');
    const known=model.courses.every(c=>c.units!==null),units=model.courses.reduce((n,c)=>n+(c.units||0),0);
    const enrolled=model.courses.filter(c=>courseStatus(c)==='Enrolled').length,wait=model.courses.filter(c=>courseStatus(c)==='Wait Listed').length;
    label(`${model.courses.length} courses   ·   ${known?units+' units':'Units not shown'}   ·   ${enrolled} enrolled   ·   ${wait} waitlisted   ·   ${model.courses.length-enrolled-wait} planned`,PAD,106,14);
    let y=148;
    for(const row of rows){
      row.items.forEach((p,i)=>{
        const x=PAD+i*(CW+GAP),{c}=p;
        round(x,y+2,CW,row.height,12,'#e1e6ed');round(x,y,CW,row.height,12,'#fff');
        round(x,y,CW,row.header,[12,12,0,0],courseHeaderFill(ctx,y,row.header,c.color));
        label(c.course,x+16,y+16,20,true);right(c.units===null?'Units —':c.units+' units',x+CW-16,y+22,11,true,'#394353');
        p.title.forEach((v,j)=>label(v,x+16,y+52+j*18,13,false,'#394353'));
        let sy=y+row.header;
        if(!p.sections.length){label('Section details not shown',x+16,sy+10,12,false,'#85909f');sy+=44;}
        for(const {s,instructors} of p.sections){
          rect(x+16,sy,IN,1,'#edf0f4');label(s.section,x+16,sy+11,12,true);
          const waiting=s.status==='Wait Listed',ok=s.status==='Enrolled';
          const state=waiting?(s.position===null?'Waitlisted':'Waitlist #'+s.position):s.status;
          font(11,true);const sw=ctx.measureText(state).width+16;
          round(x+CW-16-sw,sy+6,sw,22,5,waiting?'#fff2d8':ok?'#eaf6ef':'#f0f2f5');
          right(state,x+CW-24,sy+12,11,true,waiting?'#91600d':ok?'#28744e':'#6c7889');
          label('SEATS FILLED',x+16,sy+36,10,true,'#8c95a2');label('WAITLIST',x+IN/2+16,sy+36,10,true,'#8c95a2');
          label(seatLabel(s),x+16,sy+52,17,true);
          label(`${fmt(s.waitlist.count)} / ${fmt(s.waitlist.capacity)}`,x+IN/2+16,sy+52,17,true);
          drawInstructors(instructors,x+16,sy+76,11,round,label);
          sy+=85+instructors.length*INSTRUCTOR_LINE_HEIGHT;
        }
        rect(x+16,sy+2,IN,1,'#edf0f4');
        p.times.forEach((v,j)=>label(v,x+16,sy+18+j*15,11,false,'#748091'));
      });
      y+=row.height+GAP;
    }
    const calY=y+2;
    round(PAD,calY,W-PAD*2,scheduleHeight,12,'#fff');
    label('Weekly schedule',PAD+18,calY+17,18,true);
    right('Course colors match the cards above',W-PAD-18,calY+22,11,false,'#8993a0');
    if(!events.length)label('Meeting times are not available in the selected courses. See the course cards.',PAD+18,calY+63,13,false,'#7c8796');
    else{
      const gx=PAD+74,gy=calY+76,gw=W-PAD-gx-18,dw=gw/days.length;
      days.forEach((day,i)=>label(day,gx+i*dw+8,calY+53,12,true,'#697688'));
      for(let min=first;min<=last;min+=30){const ly=gy+(min-first)/60*hourHeight;rect(gx,ly,gw,1,min%60?'#f2f4f7':'#e5eaf0');if(min%60===0)right(clock(min),gx-12,ly-6,10,false,'#8a94a2');}
      for(let i=0;i<=days.length;i++)rect(gx+i*dw,gy,1,gridHeight,'#edf0f4');
      for(let day=0;day<days.length;day++){
        const daily=events.filter(e=>e.day===day).sort((a,b)=>a.start-b.start || a.end-b.end);
        const groups=[];for(const e of daily){let group=groups[groups.length-1];if(!group || e.start>=group.end){group={events:[],end:e.end};groups.push(group);}group.events.push({...e});group.end=Math.max(group.end,e.end);}
        for(const group of groups){
          const ends=[];for(const e of group.events){let lane=ends.findIndex(end=>end<=e.start);if(lane<0)lane=ends.length;e.lane=lane;ends[lane]=e.end;}
          const lanes=ends.length;
          for(const e of group.events){
            const ew=(dw-8)/lanes-4,ex=gx+day*dw+4+e.lane*((dw-8)/lanes),ey=gy+(e.start-first)/60*hourHeight+1,eh=(e.end-e.start)/60*hourHeight-2;
            round(ex,ey,ew,eh,5,e.color);
            const title=e.course+(ew>155 && e.section?' · '+e.section:'');
            if(eh>=29){label(fit(title,ew-12,12),ex+6,ey+6,12,true);const time=(ew<=155 && e.section?e.section+' ':'')+clock(e.start,false)+'–'+clock(e.end,false);label(fit(time,ew-12,10),ex+6,ey+23,10,false,'#4b5665');}
            else if(eh>=13)label(fit(e.course+' '+clock(e.start,false),ew-8,10),ex+4,ey+2,10,true);
          }
        }
      }
    }
    const noteY=calY+scheduleHeight+14;
    label('*Seat availability may include reserved seats. The grid shows recurring meeting times, including waitlisted classes.',PAD+6,noteY,11,false,'#8993a0');
    if(schedule.unparsed.length)label('Some meeting times could not be placed on the grid; their original text is retained in the course cards.',PAD+6,noteY+18,11,false,'#8993a0');
    label('SFU Helper',PAD,H-27,11,true,'#9a2538');
    const stamp=new Date(model.createdAt).toLocaleString('en-CA',{timeZone:'America/Vancouver',dateStyle:'medium',timeStyle:'short'})+' · Vancouver';right(stamp,W-PAD,H-27,11,false,'#8993a0');
    return canvas;
  }
  function renderEnrollmentCanvas(model, doc) {
    if(model.courses.length>1)return renderOverviewCanvas(model,doc);
    const W=800, SCALE=2, X=24, CARD=752, INNER=704;
    const canvas=doc.createElement('canvas'), ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Image rendering is unavailable.');
    const font=(size=13,bold=false)=>{ctx.font=`${bold?'600':'400'} ${size}px Arial, Helvetica, sans-serif`;};
    function wrap(value,width,size=13) {
      font(size);const result=[];
      for(const paragraph of String(value || '').split('\n')) {
        let line='';
        for(const word of paragraph.split(/\s+/).filter(Boolean)) {
          if(ctx.measureText(word).width>width){
            if(line){result.push(line);line='';}let chunk='';
            for(const ch of word){if(chunk && ctx.measureText(chunk+ch).width>width){result.push(chunk);chunk='';}chunk+=ch;}line=chunk;
          }else if(line && ctx.measureText(line+' '+word).width>width){result.push(line);line=word;}
          else line+=(line?' ':'')+word;
        }
        if(line)result.push(line);
      }
      return result;
    }
    const prepared=model.courses.map(c=>{
      const title=wrap(c.title,INNER-110,16);
      const contexts=[...new Set(c.sections.map(s=>[s.campus,s.method].filter(Boolean).join(' · ')).filter(Boolean))];
      const meta=contexts.flatMap(v=>wrap(v,INNER,12));
      const header=62+title.length*22+(meta.length?10+meta.length*17:0)+18;
      const sections=c.sections.map(s=>{
        const instructors=layoutInstructors(s,INNER,12,ctx,font,wrap);
        return {s,instructors,height:78+(instructors.length?instructors.length*INSTRUCTOR_LINE_HEIGHT+8:0)};
      });
      const times=[...c.times.filter(time=>!isDatedMeeting(time)),...roomSummaries(c),...datedSummaries(c)].flatMap(v=>wrap(v,INNER-22,12));
      const timeHeight=times.length?28+times.length*18:0;
      return {c,title,meta,header,sections,times,timeHeight,
        height:header+28+Math.max(78,sections.reduce((n,s)=>n+s.height,0))+timeHeight+18};
    });
    const multi=model.courses.length>1, start=multi?164:106;
    const footer=wrap('*Available seats may be reserved. Counts reflect this snapshot.',W-64,11);
    const H=start+prepared.reduce((n,p)=>n+p.height+16,0)+footer.length*16+76;
    if(H>15000)throw Error('Too many courses for one PNG. Share one semester or course at a time.');
    canvas.width=W*SCALE;canvas.height=H*SCALE;ctx.scale(SCALE,SCALE);ctx.textBaseline='top';
    const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
    const round=(x,y,w,h,r,color)=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=color;ctx.fill();};
    const label=(value,x,y,size=13,bold=false,color='#202733')=>{font(size,bold);ctx.fillStyle=color;ctx.fillText(String(value),x,y);};
    const right=(value,x,y,size=13,bold=false,color)=>{font(size,bold);label(value,x-ctx.measureText(value).width,y,size,bold,color);};
    const line=(y)=>rect(X+24,y,INNER,1,'#e8ebef');
    rect(0,0,W,H,'#f3f5f8');
    round(24,24,46,30,5,'#a6192e');label('SFU',31,30,18,true,'#fff');
    label('mySchedule',82,25,23,false,'#a6192e');
    right('SFU HELPER',W-26,27,10,true,'#7c8594');right(model.term,W-26,44,14,true,'#333d4b');
    label(multi?'MY COURSE ENROLLMENT':'COURSE ENROLLMENT',26,76,11,true,'#78818f');
    if(multi){
      const units=model.courses.every(c=>c.units!==null)?model.courses.reduce((n,c)=>n+c.units,0):null;
      const enrolled=model.courses.filter(c=>courseStatus(c)==='Enrolled').length;
      const wait=model.courses.filter(c=>courseStatus(c)==='Wait Listed').length;
      const stats=[[model.courses.length,'courses'],[units===null?'—':units+' units','planned workload'],[enrolled,'enrolled'],[wait,'waitlisted']];
      stats.forEach(([value,name],i)=>{const x=26+i*190;label(value,x,104,24,true);label(name,x,133,11,false,'#78818f');});
    }
    let y=start;
    for(const p of prepared){
      const {c}=p;
      round(X,y+2,CARD,p.height,14,'#e2e7ee');round(X,y,CARD,p.height,14,'#fff');
      round(X,y,CARD,p.header,[14,14,0,0],courseHeaderFill(ctx,y,p.header,c.color));
      label(c.course,X+24,y+20,23,true);
      round(W-132,y+22,82,27,7,'#ffffffa6');
      const unitLabel=c.units===null?'Units —':c.units.toFixed(1)+' units';
      font(12,true);label(unitLabel,W-91-ctx.measureText(unitLabel).width/2,y+30,12,true,'#394353');
      p.title.forEach((v,i)=>label(v,X+24,y+60+i*22,16,false,'#394353'));
      p.meta.forEach((v,i)=>label(v,X+24,y+70+p.title.length*22+i*17,12,false,'#394353'));
      let sy=y+p.header;
      round(X+16,sy,CARD-32,27,5,'#f5f6f8');
      const cols=[X+24,X+176,X+358,X+540];
      ['Section','Seats filled','Waitlist','Your status'].forEach((v,i)=>label(v,cols[i],sy+8,11,true,'#7c8594'));
      sy+=28;
      if(!p.sections.length)label('Section details not shown',cols[0],sy+24,13,false,'#7b8492');
      for(let i=0;i<p.sections.length;i++){
        const {s,instructors,height}=p.sections[i];if(i)line(sy);
        label(s.section,cols[0],sy+17,14,true);
        label(s.classNumber?'Class '+s.classNumber:'Class —',cols[0],sy+41,11,false,'#8a929e');
        label(seatLabel(s),cols[1],sy+16,19,true);
        const available=s.seatsFull?0:s.seats.count!==null && s.seats.capacity!==null?Math.max(0,s.seats.capacity-s.seats.count):null;
        label(available===null?'Not shown':available+' available*',cols[1],sy+42,11,false,'#8a929e');
        label(`${fmt(s.waitlist.count)} / ${fmt(s.waitlist.capacity)}`,cols[2],sy+16,19,true);
        label('people / capacity',cols[2],sy+42,11,false,'#8a929e');
        const waiting=s.status==='Wait Listed',enrolled=s.status==='Enrolled';
        const color=waiting?'#936215':enrolled?'#28744e':'#667282';
        const bg=waiting?'#fff4df':enrolled?'#eaf6ee':'#f0f2f5';
        round(cols[3]-8,sy+10,164,52,8,bg);
        label(waiting?'#'+fmt(s.position):s.status,cols[3]+2,sy+17,waiting?23:15,true,color);
        label(waiting?'your waitlist position':enrolled?'Place confirmed':'Not confirmed',cols[3]+2,sy+43,11,false,color);
        drawInstructors(instructors,cols[0],sy+69,12,round,label);
        sy+=height;
      }
      if(p.times.length){
        line(sy+3);label('Meeting times',X+24,sy+15,11,true,'#89929f');
        p.times.forEach((v,i)=>label(v,X+24,sy+35+i*18,12,false,'#657080'));
      }
      y+=p.height+16;
    }
    footer.forEach((v,i)=>label(v,32,y+4+i*16,11,false,'#8b94a2'));
    label('SFU Helper',26,H-30,11,true,'#9a2538');
    const stamp=new Date(model.createdAt).toLocaleString('en-CA',{timeZone:'America/Vancouver',dateStyle:'medium',timeStyle:'short'})+' · Vancouver';
    right(stamp,W-26,H-30,11,false,'#8b94a2');
    return canvas;
  }
  function renderCanvas(model, doc = document) {
    if(model.kind==='enrollment')return renderEnrollmentCanvas(model,doc);
    const W=800,SCALE=2,PAD=24,CARD=W-PAD*2;
    const canvas=doc.createElement('canvas'),ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Image rendering is unavailable.');
    const font=(size=13,bold=false)=>{ctx.font=`${bold?'600':'400'} ${size}px Arial, Helvetica, sans-serif`;};
    function wrap(value,width,size=12){
      font(size);const out=[];let line='';
      for(const word of String(value || '').split(/\s+/).filter(Boolean)){
        if(ctx.measureText(word).width>width){if(line){out.push(line);line='';}for(const ch of word){if(line && ctx.measureText(line+ch).width>width){out.push(line);line='';}line+=ch;}}
        else if(line && ctx.measureText(line+' '+word).width>width){out.push(line);line=word;}
        else line+=(line?' ':'')+word;
      }
      if(line)out.push(line);return out;
    }
    const rows=model.courses.map(c=>{const notes=wrap(c.note || c.status,330,12);return {c,notes,height:Math.max(68,44+notes.length*16)};});
    const cardY=254,rowsY=cardY+88,rowsHeight=rows.reduce((n,p)=>n+p.height,0);
    const panelHeight=88+rowsHeight+10,H=cardY+panelHeight+108;
    if(H>15000)throw Error('Too many courses for one PNG. Share one semester at a time.');
    canvas.width=W*SCALE;canvas.height=H*SCALE;ctx.scale(SCALE,SCALE);ctx.textBaseline='top';
    const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
    const round=(x,y,w,h,r,color)=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=color;ctx.fill();};
    const label=(v,x,y,size=13,bold=false,color='#26313f')=>{font(size,bold);ctx.fillStyle=color;ctx.fillText(String(v),x,y);};
    const right=(v,x,y,size=13,bold=false,color)=>{font(size,bold);label(v,x-ctx.measureText(v).width,y,size,bold,color);};
    const center=(v,x,y,size=13,bold=false,color)=>{font(size,bold);label(v,x-ctx.measureText(v).width/2,y,size,bold,color);};
    rect(0,0,W,H,'#f3f5f8');round(PAD,24,46,30,5,'#a6192e');label('SFU',PAD+7,30,18,true,'#fff');
    label('SFU Helper',82,26,23,true);label('SEMESTER RECAP',PAD+2,77,11,true,'#85909f');
    right(model.term,W-PAD,31,17,true,'#475365');
    round(PAD,108,CARD,126,14,'#fff');round(PAD+20,129,4,83,2,'#a6192e');
    label('Term GPA',PAD+38,128,12,true,'#85909f');
    const value=model.gpa===null?'—':model.gpa.toFixed(2);label(value,PAD+38,153,46,true);
    font(46,true);label('/ 4.33',PAD+48+ctx.measureText(value).width,177,17,false,'#9ba3af');
    rect(385,133,1,76,'#edf0f4');
    label(fmt(model.gpaCredits),421,143,28,true);label('GPA units',421,183,12,false,'#8993a0');
    label(model.courses.length,624,143,28,true);label('courses',624,183,12,false,'#8993a0');
    round(PAD,cardY+2,CARD,panelHeight,14,'#e1e6ed');round(PAD,cardY,CARD,panelHeight,14,'#fff');
    label('Course results',PAD+24,cardY+20,17,true);
    right(model.courses.length+' courses',W-PAD-24,cardY+24,11,false,'#8993a0');
    round(PAD+14,cardY+55,CARD-28,27,5,'#f5f6f8');
    label('Course',PAD+24,cardY+63,11,true,'#84909e');
    center('Units',454,cardY+63,11,true,'#84909e');center('Grade',574,cardY+63,11,true,'#84909e');right('Points',W-PAD-24,cardY+63,11,true,'#84909e');
    let y=rowsY;
    for(let i=0;i<rows.length;i++){
      const {c,notes,height}=rows[i];
      if(i)rect(PAD+24,y,CARD-48,1,'#edf0f4');
      label(c.course,PAD+24,y+15,16,true);notes.forEach((v,j)=>label(v,PAD+24,y+39+j*16,12,false,'#8993a0'));
      center(fmt(c.units),454,y+25,15,false,'#667384');
      round(542,y+14,64,38,8,'#f1f3f7');center(c.grade || '—',574,y+23,20,true);
      const excluded=Boolean(c.note) || /transfer|planned|in progress/i.test(c.status);
      const points=!excluded && Object.prototype.hasOwnProperty.call(POINTS,c.grade)?POINTS[c.grade].toFixed(2):'—';
      right(points,W-PAD-24,y+25,15,false,'#667384');
      y+=height;
    }
    const note=wrap('Based on saved course history. GPA exclusions are shown beneath each affected course.',CARD-16,11);
    note.forEach((v,i)=>label(v,PAD+4,cardY+panelHeight+18+i*16,11,false,'#8993a0'));
    label('SFU Helper',PAD,H-28,11,true,'#9a2538');
    const stamp=new Date(model.createdAt).toLocaleString('en-CA',{timeZone:'America/Vancouver',dateStyle:'medium',timeStyle:'short'})+' · Vancouver';
    right(stamp,W-PAD,H-28,11,false,'#8993a0');
    return canvas;
  }
  function pngBlob(canvas) {
    return new Promise((resolve,reject)=> {
      const timer=setTimeout(()=>reject(Error('Image encoding timed out.')),8000);
      try {canvas.toBlob(blob=>{clearTimeout(timer);blob?resolve(blob):reject(Error('PNG encoding failed.'));},'image/png');}
      catch(error){clearTimeout(timer);reject(error);}
    });
  }
  function deadline(promise,ms) {
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Clipboard request timed out.')),ms);})]).finally(()=>clearTimeout(timer));
  }
  let lastCanvas=null, lastModel=null, notice=null;
  function download(canvas,model) {
    const a=document.createElement('a');
    a.href=canvas.toDataURL('image/png');
    a.download=`SFU-Helper-${model.kind}-${model.term.replace(/[^a-z0-9]+/gi,'-')}.png`;
    a.click();
  }
  function preview(canvas,model) {
    document.getElementById('sfu-share-dialog')?.remove();
    const dialog=document.createElement('dialog');dialog.id='sfu-share-dialog';dialog.dataset.sfuShareUi='true';
    dialog.setAttribute('aria-label','Screenshot preview');
    const head=document.createElement('div');head.className='sfu-share-dialog-head';
    const title=document.createElement('strong');title.textContent=model.term+' · Screenshot preview';head.append(title);
    const close=document.createElement('button');close.textContent='Close';close.type='button';close.addEventListener('click',()=>dialog.close());head.append(close);
    const img=document.createElement('img');img.src=canvas.toDataURL('image/png');img.alt=`${model.term} ${model.kind} snapshot`;
    const actions=document.createElement('div');actions.className='sfu-share-dialog-actions';
    const copy=document.createElement('button');copy.type='button';copy.textContent='Copy screenshot';
    const result=document.createElement('span');result.setAttribute('role','status');
    copy.addEventListener('click',async()=>{const ok=await copyCanvas(canvas,model,copy);result.textContent=ok?'Screenshot copied.':'Copy blocked. Try Download PNG.';});
    const save=document.createElement('button');save.type='button';save.textContent='Download PNG';save.addEventListener('click',()=>download(canvas,model));
    actions.append(result,copy,save);dialog.append(head,img,actions);document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();
  }
  function notify(message,canvas,model) {
    notice?.remove();notice=document.createElement('div');notice.id='sfu-share-notice';notice.dataset.sfuShareUi='true';notice.setAttribute('role','status');
    const label=document.createElement('span');label.textContent=message;notice.append(label);
    if(canvas)for(const [name,fn] of [['Preview',()=>preview(canvas,model)],['Download PNG',()=>download(canvas,model)]]) {
      const b=document.createElement('button');b.type='button';b.textContent=name;b.addEventListener('click',fn);notice.append(b);
    }
    const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Dismiss sharing status');close.addEventListener('click',()=>notice?.remove());notice.append(close);
    document.body.append(notice);
  }
  async function copyCanvas(canvas,model,button) {
    if(button?.disabled)return;
    if(button)button.disabled=true;
    try {
      if(!navigator.clipboard?.write || typeof ClipboardItem==='undefined')throw Error('Image clipboard is unavailable in this browser.');
      // Start the clipboard write in the click handler, before PNG encoding completes.
      const blob=pngBlob(canvas);blob.catch(()=>{});
      const write=navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
      await deadline(write,12000);
      notify('Screenshot copied. Paste with ⌘V / Ctrl+V.',canvas,model);
      return true;
    } catch(error) {
      notify(`Could not copy: ${clean(error?.message || error)} Use Download PNG or try Copy in the preview.`,canvas,model);
      return false;
    } finally {if(button)button.disabled=false;}
  }
  function copy(model,button) {
    try {lastModel=model;lastCanvas=renderCanvas(model);return copyCanvas(lastCanvas,model,button);}
    catch(error){notify(clean(error?.message || error));return Promise.resolve(false);}
  }
  root.SFUShareSnapshot={enrollmentModel,readCourse,readMeetings,courseStatus,gradesModel,renderCanvas,pngBlob,copy,
    showError:error=>notify(clean(error?.message || error))};
})(globalThis);
