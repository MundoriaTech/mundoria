/* Regression tests of actual booking/auth handlers against synthetic services.
 * Usage: npm run test:booking-handover
 * No network, real credentials, customer records, email or payment operations.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(process.argv[2]);
const native = createRequire(path.join(root, 'package.json'));
const ts = native('typescript');
const { z } = native('zod');
const U = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const other = '44444444-4444-4444-8444-444444444444';
const noNetwork = () => { throw new Error('NETWORK IS DISABLED IN QA'); };
function makeDb(state) {
  return {
    rpc(name, parameters) {
      if (name === 'customer_rebook_pilot_candidates') {
        const candidates = (state.rebookCandidates ?? []).filter((row) => row.booking_id === parameters.p_booking_id);
        return Promise.resolve({ data: state.rebookAttempts?.length && state.suppressRebookAfterClaim ? [] : candidates, error: null });
      }
      if (name !== 'submit_cleaner_application') throw new Error('Unexpected RPC ' + name);
      return { async single() {
        const application = parameters.p_application;
        if (state.concurrentAppointment) {
          state.concurrentAppointment = false;
          state.takenInterviewSlots.push(application.interview_scheduled_at);
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "cleaner_profiles_interview_slot_idx"' } };
        }
        if (state.failWorkPreferences) {
          return { data: null, error: { code: '23514', message: 'Injected availability constraint failure' } };
        }
        const submitted = !state.cleaner.onboarding_complete;
        if (submitted) {
          Object.assign(state.cleaner, application, { onboarding_complete: true });
          state.savedPreferences = { areas: parameters.p_areas, services: parameters.p_services, availability: parameters.p_availability };
          state.writes.push({ table: 'cleaner_profiles', op: 'update', value: structuredClone(state.cleaner) });
        }
        const { application_reference, interview_scheduled_at } = state.cleaner;
        return { data: { application_reference, interview_scheduled_at, submitted }, error: null };
      } };
    },
    storage: { from: (bucket) => ({
      list: async () => ({
        data: (state.storedFiles ?? ['replacement.jpg']).map(name => ({ id: name, name, created_at: '2026-12-10T10:00:00Z' })),
        error: null,
      }),
      getPublicUrl: (path) => ({ data: { publicUrl: `https://qa.invalid/storage/v1/object/public/${bucket}/${path}` } }) }) },
    auth: { admin: { createUser: async (payload) => {
      state.createdUsers.push(payload);
      return { data: { user: { id: U, user_metadata: payload.user_metadata } }, error: null };
    } } },
    from(table) {
    const query = {table, op:'select', filters:[], value:null};
    const chain = {};
    for (const method of ['select','order','limit','range','or']) chain[method] = () => chain;
    chain.select = (_columns, options) => {
      if (options?.head) query.head = true;
      return chain;
    };
    for (const method of ['eq','neq','is','in','not','lt','gte','ilike']) chain[method] = (...args) => {query.filters.push([method,...args]);return chain;};
    for (const method of ['insert','update','upsert','delete']) chain[method] = value => {query.op=method;query.value=value;return chain;};
    function result(single = false) {
      state.queries.push(structuredClone(query));
      if (table === 'user_activity_events' && state.failActivity) throw new Error('Injected analytics storage outage');
      if (table === 'email_signup_challenges') {
        if (query.op === 'upsert') {
          state.challenge = { id: B, created_at: state.now ?? '2026-12-08T12:00:00Z', ...state.challenge, ...query.value };
          return { data: null, error: null };
        }
        if (query.op === 'delete') state.challenge = null;
        if (query.op === 'update') Object.assign(state.challenge, query.value);
        return { data: state.challenge ? [state.challenge] : [], count: 0, error: null };
      }
      if (query.op !== 'select') {
        if (table === 'customer_rebook_pilot_attempts') {
          if (query.op === 'insert') {
            if (state.rebookAttempts.some((attempt) => attempt.customer_id === query.value.customer_id)) {
              return { data: null, error: { code: '23505' } };
            }
            state.rebookAttempts.push({ ...query.value, outcome: 'claimed' });
          } else if (query.op === 'update') {
            const attempt = state.rebookAttempts.find((row) => row.booking_id === query.filters[0][2]);
            Object.assign(attempt, query.value);
          }
          return { data: null, error: null };
        }
        if (table === 'profiles' && state.failStripeLink && query.value?.stripe_account_id) {
          return { data: null, error: { message: 'Injected account link failure' } };
        }
        state.writes.push(structuredClone(query));
        if (table === 'skills_exam_attempts' && query.op === 'insert') {
          state.skillsExamAttempts.unshift({ created_at: state.now ?? '2026-12-08T12:00:00Z', ...query.value });
        }
        if (table === 'booking_drafts' && state.testAssistedDates) {
          state.draft = { id: other, ...state.draft, ...query.value };
          return { data: state.draft, error: null };
        }
        if (table === 'addresses' && query.op === 'insert' && state.testAssistedDates) {
          state.address = { id: A, ...query.value };
          return { data: state.address, error: null };
        }
        // Recurring scenarios apply booking updates for real, including
        // filters on a JSON field ("deferred_offer->>appliedToBookingId").
        if (table === 'bookings' && query.op === 'update' && state.testRecurringCalendar) {
          const pick = (row, key) => {
            const [column, field] = key.split('->>');
            return field ? (row[column]?.[field] ?? null) : row[key];
          };
          const hit = state.bookings.filter(row => query.filters.every(([op, key, value]) =>
            op === 'eq' ? pick(row, key) === value : op === 'is' ? (pick(row, key) ?? null) === value :
              op === 'in' ? value.includes(pick(row, key)) : true,
          ));
          hit.forEach(row => Object.assign(row, structuredClone(query.value)));
          return { data: hit.map(row => ({ ...row })), error: null };
        }
        if (table === 'bookings' && query.op === 'insert') {
          if (state.testRecurringCalendar && Array.isArray(query.value)) {
            const rows = query.value.map((row, index) => ({ id: `follow-on-${state.bookings.length + index}`, ...row }));
            state.bookings.push(...rows);
            return { data: rows, error: null };
          }
          if (state.freeHourConcurrentRedemption && query.value.offer_kind === 'free_hour_code') {
            return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "free_hour_code_redemptions_pkey"' } };
          }
          state.bookings.push({id:B,...query.value});
          if (query.value.offer_kind === 'free_hour_code') {
            (state.freeHourRedemptions ??= []).push({customer_id: query.value.customer_id, booking_id: B});
          }
          if (state.concurrentInsert) {
            state.concurrentInsert=false;
            return {data:null,error:{code:'23505',message:'Another request already committed this SetupIntent'}};
          }
          return {data:state.bookings.at(-1),error:null};
        }
        return {data:{id:B,...query.value},error:null};
      }
      if (table === 'skills_exam_attempts') {
        const attempts = state.skillsExamAttempts.filter((row) =>
          query.filters.every(([operator, key, value]) => operator !== 'eq' || row[key] === value),
        );
        return { data: single ? attempts[0] ?? null : attempts, error: null };
      }
      if (table === 'admin_action_logs') {
        const mark = state.writes.findLast((row) => row.table === table && query.filters.every(([operator, key, value]) =>
          operator === 'eq' ? row.value[key] === value : operator !== 'in' || value.includes(row.value[key]),
        ));
        return { data: mark?.value ?? null, error: null };
      }
      if (table === 'free_hour_code_redemptions') {
        const claim = (state.freeHourRedemptions ?? []).find(row => query.filters.every(([, key, value]) => row[key] === value));
        return { data: claim ?? null, error: null };
      }
      if (table === 'bookings' && query.head) {
        const count = state.bookings.filter(row => query.filters.every(([op, key, value]) =>
          op === 'eq' ? row[key] === value : op !== 'neq' || row[key] !== value,
        )).length;
        return { data: null, count, error: null };
      }
      if (state.testRecurringCalendar && table === 'bookings' && !single) {
        const rows = state.bookings.filter(row => query.filters.every(([op,key,value]) =>
          op === 'eq' ? row[key] === value : op === 'gte' ? row[key] >= value :
            op === 'is' ? (row[key] ?? null) === value : op === 'in' ? value.includes(row[key]) : true,
        ));
        return { data: rows, error: null };
      }
      let data = table === 'profiles' ? state.profile : table === 'cleaner_profiles' ? state.cleaner : table === 'addresses' ? state.address : table === 'booking_drafts' ? state.draft : table === 'bookings' ? state.bookings.find(row=>query.filters.every(([op,k,v])=>op !== 'eq' || row[k] === v)) ?? null : null;
      if (data && !query.filters.every(([op,k,v])=>op !== 'eq' || data[k] === v)) data=null;
      return {data,error:null};
    }
    chain.single = chain.maybeSingle = async()=>result(true);
    chain.then = (ok,bad)=>Promise.resolve(result()).then(ok,bad);
    return chain;
  }};
}
function setup(changes={}) {
  const state={
    profile:{id:U,role:'customer',closed_at:null,restricted_at:null,email:'qa@seed.mundoria.local',full_name:'Mundoria QA',phone:null,stripe_customer_id:'cus_qa',notification_preferences:{email:false,sms:false}},
    address:{id:A,customer_id:U,address_line_1:'23 Colmore Row',city:'Birmingham',postcode:'B3 2BS',num_bedrooms:1,num_bathrooms:1,num_other_rooms:0,property_type:'house'},
    bookings:[],writes:[],queries:[],changedPro:0,skillsExamAttempts:[],takenInterviewSlots:[],createdUsers:[],sentEmails:[],
    metadata:{supabase_user_id:U,address_id:A,service_type:'one_off',cleaning_standard:'essential',selected_add_ons:'',amount_pence:'4400',work_hours:'2',scheduled_date:'2027-01-15',scheduled_time:'09:00'},
    ...changes,
  };
  const db=makeDb(state);
  class Clock extends Date {
    constructor(...args){super(...(args.length?args:[state.now??'2026-12-08T12:00:00Z']));}
    static now(){return Date.parse(state.now??'2026-12-08T12:00:00Z');}
  }
  const stubs={
    'next/server':{NextResponse:{json:(value,opts={})=>new Response(JSON.stringify(value),{status:opts.status??200,headers:{'content-type':'application/json'}}),redirect:(url,status)=>Object.assign(new Response(null,{status,headers:{location:String(url)}}),{cookies:{set:()=>{}}})}},
    'next/headers':{cookies:()=>({get:()=>undefined})},
    '@sentry/nextjs':{captureException:()=>{}},
    'twilio':noNetwork,
    '@/lib/notifications/booking-sms':{sendBookingSms:async()=>false},
    'lucide-react':{},
    '@supabase/supabase-js':{createClient:noNetwork},
    '@supabase/auth-helpers-nextjs':{createRouteHandlerClient:()=>({auth:{verifyOtp:async()=>({error:state.authError?new Error(state.authError):null}),exchangeCodeForSession:async()=>({error:state.authError?new Error(state.authError):null}),getUser:async()=>({data:{user:state.unauthenticated?null:{id:U,email:state.profile.email,user_metadata:{}}}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:state.aal??'aal2'}})}}})},
    '@/lib/supabase/admin':{createAdminClient:()=>db},
    '@/lib/supabase/server':{createServerClient:()=>({ ...db, auth:{getUser:async()=>({data:{user:null}})} })},
    '@/lib/seo/site':{buildPrivateMetadata:()=>({})},
    '@/components/customer/booking-wizard':{BookingWizard:()=>null},
    '@/lib/bookings/drafts':{
      getBookingDraftByToken:async()=>state.draft,
      claimBookingDraftForUser:async (_token,userId)=>{
        if(state.draft && !state.draft.user_id && !state.draft.completed_at) state.draft.user_id=userId;
        return state.draft?.user_id===userId ? state.draft : null;
      },
      completeBookingDraft:async input=>{
        (state.draftCompletions??=[]).push(input);
        if(state.draft?.user_id===input.userId && state.draft?.resume_token===input.resumeToken) {
          state.draft.completed_at='2026-12-08T12:00:00Z';
          state.draft.completed_booking_id=input.bookingId;
        }
      },
    },
    'next/navigation':{redirect:(url)=>{throw new Error('REDIRECT '+url);}},
    '@/lib/supabase/request-client':{getRequestUser:async()=>({user:state.unauthenticated?null:{id:U},supabase:db})},
    '@/lib/stripe/server':{getStripe:()=>({setupIntents:{retrieve:async()=>({id:'seti_qa',status:'succeeded',payment_method:'pm_qa',metadata:state.metadata})}})},
    '@/lib/payments/lifecycle':{
      getPaymentTimingSettings:async()=>({payment_auth_open_hours_before:48}),
      createBookingSetupIntent:async input=>{state.metadata={...input.metadata,supabase_user_id:U,amount_pence:String(input.amount)};return {id:'seti_qa',client_secret:'synthetic-only'};},
      confirmBookingSetupIntentWithSavedCard:async input=>{state.metadata={...input.metadata,supabase_user_id:U,amount_pence:String(input.amount)};return {id:'seti_qa',status:'succeeded'};},
    },
    '@/lib/bookings/recurring':{createRecurringFollowOnBookings:async()=>[]},
    '@/lib/sales/attribution':{attributeBooking:async()=>{}},
    '@/lib/bookings/redeem-first-visit-offer':{resolveFirstVisitOffer:async()=>null,resolvePercentOffer:async()=>null,stampFirstVisitOfferLead:async()=>{}},
    '@/lib/email/send-email':{sendBrandedEmail:async(message)=>{state.sentEmails.push(message);return true;}},
    '@/lib/matching/engine':{runMatchingEngine:async()=>({matched:false})},
    '@/lib/zoho/booking-email':{usesZohoBookingEmailPreview:()=>false,sendZohoBookingEmailPreview:async()=>{}},
    '@/lib/zoho/booking-notes':{noteBookingInZoho:async()=>{}},
    '@/lib/zoho/crm':{upsertZohoContact:async()=>{},upsertZohoLead:async()=>{},syncSignupToZoho:async()=>{}},
    '@/lib/zoho/recruit':{upsertZohoCandidate:async()=>{}},
    '@/lib/zoho/sync-jobs':{syncCleanerToZoho:async()=>{}},
    '@/lib/cleaner/interview-availability':{listTakenInterviewSlots:async()=>state.takenInterviewSlots},
    '@/lib/notifications/send':{createInAppNotification:async()=>{},sendOneSignalNotification:async()=>{}},
    '@/lib/bookings/cancel-booking':{cancellationWriteFields:()=>({status:'cancelled'}),planCancellationFee:async()=>({totalPence:4400,feePence:0,refundPence:4400})},
    '@/lib/bookings/series-actions':{changePro:async()=>{state.changedPro++;},cancelSeriesVisits:async()=>({})},
    '@/lib/payments/service':{refundBookingPayment:async()=>{}},
    '@/lib/notifications/admin':{alertAdmins:async()=>{}},
    '@/lib/auth/notify-email-changed':{notifyEmailChangeCompleted:async()=>{}},
    '@/lib/auth/welcome-email':{sendAccountWelcomeIfNeeded:async()=>{}},
    '@/lib/auth/notify-admin-signup':{notifyAdminUserSignedUp:async()=>{}},
    '@/lib/auth/send-auth-link-email':{resolveAppUrl:()=> 'https://qa.invalid'},
    '@/lib/outreach/engine':{captureSignupLead:async()=>{}},
  };
  const cache=new Map();
  function load(name) {
    if (Object.hasOwn(stubs,name)) return stubs[name];
    if(name==='zod')return {z};
    let file=name.startsWith('@/') ? path.join(root,name.slice(2)) : path.isAbsolute(name) ? name : path.join(root,name);
    if(!fs.existsSync(file)) file += fs.existsSync(file+'.ts')?'.ts':'.tsx';
    if(cache.has(file))return cache.get(file).exports;
    const source=fs.readFileSync(file,'utf8');
    const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    const mod={exports:{}};cache.set(file,mod);
    const requireSource=specifier=>{
      if (Object.hasOwn(stubs,specifier)||specifier==='zod'||specifier.startsWith('@/')) return load(specifier);
      if(specifier.startsWith('.'))return load(path.resolve(path.dirname(file),specifier));
      if(specifier==='crypto'||specifier==='node:crypto')return require('node:crypto');
      if(specifier==='react/jsx-runtime'||specifier==='date-fns')return native(specifier);
      throw new Error('Unstubbed dependency '+specifier+' in '+file);
    };
    vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{Response,Request,URL,URLSearchParams,Date:Clock,Intl,Set,Map,Buffer,structuredClone,console,process:{env:state.env??{}},fetch:noNetwork},{filename:file})(requireSource,mod,mod.exports);
    return mod.exports;
  }
  return {state,load,stubs};
}
function extractInitializer(relative,name,bindings={}) {
  const source=fs.readFileSync(path.join(root,relative),'utf8');
  const tree=ts.createSourceFile(relative,source,ts.ScriptTarget.Latest,true);
  let initializer;
  function visit(node) {if(ts.isVariableDeclaration(node)&&node.name.getText(tree)===name)initializer=node.initializer.getText(tree);ts.forEachChild(node,visit);}
  visit(tree);
  if(!initializer)throw new Error('Missing '+name);
  return vm.runInNewContext('('+initializer+')',{z,...bindings});
}
const payload={addressId:A,cleaningStandard:'essential',isRecurring:false,preferSameCleaner:false,promoCode:'',recurrencePattern:null,scheduledDate:'2027-01-15',scheduledTime:'09:00',estimatedDurationHours:2,serviceCategory:'residential',serviceType:'one_off',specialInstructions:'',setupIntentId:'seti_qa'};
const rows=[];
async function check(id,scenario,expected,fn) {
  try {const actual=await fn();rows.push({id,scenario,expected,actual,pass:actual.pass});}
  catch(error){rows.push({id,scenario,expected,pass:false,harnessError:String(error.stack)});}
}
async function book(ctx,changes={}) {
  const route=ctx.load('app/api/bookings/route.ts');
  try {const r=await route.POST(new Request('https://qa.invalid/api/bookings',{method:'POST',body:JSON.stringify({...payload,...changes}),headers:{'content-type':'application/json'}}));return {status:r.status,body:await r.json()};}
  catch(error){return {thrown:String(error)};}
}

function cleanerOnboardingContext(attempts = []) {
  const context = setup({ skillsExamAttempts: attempts });
  context.state.profile.role = 'cleaner';
  context.state.cleaner = { id: U, onboarding_complete: false, verification_flags: {} };
  return context;
}

async function submitCleanerApplication(context, overrides = {}) {
  const { CHARTER_AGREEMENTS } = context.load('lib/cleaner/skills-exam.ts');
  const { CLEANER_AGREEMENT_DOCS } = context.load('lib/cleaner/onboarding-compliance.ts');
  const route = context.load('app/api/cleaner/onboarding/route.ts');
  const { slots } = await getInterviewAvailability(context);
  const startsAt = slots[0]?.startsAt;
  return route.POST(new Request('https://qa.invalid/api/cleaner/onboarding', {
    method: 'POST',
    body: JSON.stringify({
      accuracy_confirmed: true,
      agreement_keys: CLEANER_AGREEMENT_DOCS.map((doc) => doc.key),
      availability: [{ day_of_week: 1, end_time: '17:00', is_available: true, start_time: '09:00' }],
      bio: '',
      date_of_birth: '1994-01-01',
      dbs_path: 'apply',
      emergency_informed: 'yes',
      emergency_mobile: '07700900000',
      emergency_name: 'QA Contact',
      emergency_relationship: 'friend',
      equipment_ownership: 'none',
      full_name: 'Mundoria QA',
      headshot_url: 'https://qa.invalid/avatar.jpg',
      home_base: 'B3',
      home_base_lat: null,
      home_base_lng: null,
      id_document_url: U + '/id.pdf',
      insurance_path: 'none',
      interview_scheduled_at: startsAt,
      location_tracking_consent_accepted: true,
      national_insurance_number: 'JG103759A',
      phone: '07700900001',
      products_ownership: 'none',
      right_to_work_route: 'british_irish',
      safety_acknowledged: true,
      services: ['regular'],
      training_agreements: CHARTER_AGREEMENTS.map(() => true),
      transport_mode: 'car',
      utr_path: 'waiting',
      working_areas: [],
      working_radius_miles: 5,
      years_experience: 1,
      ...overrides,
    }),
  }));
}

async function getInterviewAvailability(context) {
  const route = context.load('app/api/cleaner/onboarding/route.ts');
  const response = await route.GET(new Request('https://qa.invalid/api/cleaner/onboarding'));
  return response.json();
}

function cleanerProfileWrite(context) {
  return context.state.writes.find((write) => write.table === 'cleaner_profiles' && write.op === 'update')?.value;
}

function signupRequest(route, body) {
  return new Request('https://qa.invalid/api/auth/signup/' + route, {
    method: 'POST', body: JSON.stringify(body),
  });
}

(async()=>{
for (const scenario of ['expired', 'exhausted']) {
  await check(`SIGNUP-${scenario}`, `Cleaner requests another signup code after an ${scenario} challenge`,
    'Resend can recover and verify the signup without re-entering account details', async () => {
      const context = setup();
      const { startCleanerEmailSignupOtp } = context.load('@/lib/auth/cleaner-signup-flow.ts');
      const email = 'test-cleaner@qa.invalid';
      await startCleanerEmailSignupOtp({
        appUrl: 'https://qa.invalid', request: signupRequest('', {}),
        payload: { email, full_name: 'QA Cleaner', marketing_opt_in: false, nextPath: '/cleaner/dashboard', password: 'Synthetic1!', phone: '07700900001' },
      });
      const { POST: verify } = context.load('app/api/auth/signup/verify-otp/route.ts');
      const { POST: resend } = context.load('app/api/auth/signup/resend-otp/route.ts');
      if (scenario === 'exhausted') {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          await verify(signupRequest('verify-otp', { email, code: '000000' }));
        }
      }
      context.state.now = scenario === 'expired' ? '2026-12-08T12:16:00Z' : '2026-12-08T12:02:00Z';
      const failed = await verify(signupRequest('verify-otp', { email, code: context.state.sentEmails[0].data.otpCode }));
      const replaced = await resend(signupRequest('resend-otp', { email }));
      const verified = await verify(signupRequest('verify-otp', { email, code: context.state.sentEmails.at(-1).data.otpCode }));
      return {
        failedStatus: failed.status, resendStatus: replaced.status, verifiedStatus: verified.status,
        pass: failed.status === (scenario === 'expired' ? 400 : 429) && replaced.ok &&
          context.state.sentEmails.length === 2 && verified.ok && context.state.createdUsers.length === 1 &&
          context.state.createdUsers[0].user_metadata.role === 'cleaner',
      };
    });
}

await check('ONBOARD-01', 'Resume onboarding with a saved pass and no quiz answers in the draft', 'Application keeps the original score', async () => {
  const created_at = '2026-12-07T14:00:00.000Z';
  const context = cleanerOnboardingContext([{ cleaner_id: U, created_at, score: 9, total: 12, passed: true, answers: { arrival: 1 } }]);
  const quiz = context.load('app/api/cleaner/skills-exam/route.ts');
  const status = await quiz.GET(new Request('https://qa.invalid/api/cleaner/skills-exam'));
  const response = await submitCleanerApplication(context);
  const saved = cleanerProfileWrite(context);
  return {
    status: response.status,
    score: saved?.skills_exam_score,
    pass: (await status.json()).passed === true && response.ok &&
      saved?.onboarding_complete === true && saved.skills_exam_score === 9 &&
      saved.skills_exam_completed_at === created_at && saved.skills_exam_answers?.arrival === 1,
  };
});

await check('ONBOARD-02', 'A new applicant passes the quiz and submits', 'Server marks and records the pass, then accepts the application', async () => {
  const context = cleanerOnboardingContext();
  const { SKILLS_EXAM_QUESTIONS } = context.load('lib/cleaner/skills-exam.ts');
  const { answerIsCorrect } = context.load('lib/cleaner/skills-exam-key.ts');
  const answerChoices = [0, 1, 2, 3];
  const answerPairs = answerChoices.flatMap((first) => answerChoices.filter((second) => second > first).map((second) => [first, second]));
  const answers = Object.fromEntries(SKILLS_EXAM_QUESTIONS.map(({ id, multi }) => [
    id, (multi ? answerPairs : answerChoices).find((choice) => answerIsCorrect(id, choice)),
  ]));
  const quiz = context.load('app/api/cleaner/skills-exam/route.ts');
  const marked = await quiz.POST(new Request('https://qa.invalid/api/cleaner/skills-exam', {
    method: 'POST',
    body: JSON.stringify({ answers }),
  }));
  const response = await submitCleanerApplication(context);
  const saved = cleanerProfileWrite(context);
  return {
    quizStatus: marked.status,
    submissionStatus: response.status,
    pass: (await marked.json()).passed === true && context.state.skillsExamAttempts.length === 1 &&
      response.ok && saved?.onboarding_complete === true && saved.skills_exam_score === SKILLS_EXAM_QUESTIONS.length,
  };
});

await check('ONBOARD-03', 'No recorded pass and the browser claims the skills check is complete', 'Submission is blocked before the application is saved', async () => {
  const context = cleanerOnboardingContext();
  const response = await submitCleanerApplication(context, { skills_exam_passed_check: true });
  const body = await response.json();
  return {
    status: response.status,
    pass: response.status === 400 && body.code === 'skills_check_required' && !cleanerProfileWrite(context),
  };
});

await check('ONBOARD-04', 'A saved appointment is booked by someone else before submission', 'Replace only the appointment and submit', async () => {
  const context = cleanerOnboardingContext([{ cleaner_id: U, created_at: '2026-12-07T14:00:00Z', score: 9, total: 12, passed: true, answers: { arrival: 1 } }]);
  const { startsAt } = (await getInterviewAvailability(context)).slots[0];
  context.state.takenInterviewSlots.push(startsAt);
  const conflict = await submitCleanerApplication(context, { interview_scheduled_at: startsAt });
  const rejectedBeforeSave = !cleanerProfileWrite(context);
  const { days, slots } = await getInterviewAvailability(context);
  const replacement = await submitCleanerApplication(context, { interview_scheduled_at: slots[0].startsAt });
  const saved = cleanerProfileWrite(context);
  return {
    conflict: conflict.status,
    replacement: replacement.status,
    pass: conflict.status === 409 && (await conflict.json()).code === 'appointment_selection_required' &&
      rejectedBeforeSave && days.every((day) => day.slots.every((slot) => slot.startsAt !== startsAt)) &&
      replacement.ok && saved?.interview_scheduled_at === slots[0].startsAt && saved?.id_document_url === U + '/id.pdf',
  };
});

await check('ONBOARD-05', 'Another submission wins the database appointment race', 'Return an actionable appointment conflict with no application saved', async () => {
  const context = cleanerOnboardingContext([{ cleaner_id: U, created_at: '2026-12-07T14:00:00Z', score: 9, total: 12, passed: true, answers: { arrival: 1 } }]);
  context.state.concurrentAppointment = true;
  const response = await submitCleanerApplication(context);
  const body = await response.json();
  return {
    status: response.status,
    pass: response.status === 409 && body.code === 'appointment_selection_required' && !cleanerProfileWrite(context),
  };
});

await check('ONBOARD-06', 'A saved slot is now inside the notice period', 'Return the applicant to the appointment picker', async () => {
  const context = cleanerOnboardingContext();
  const response = await submitCleanerApplication(context, { interview_scheduled_at: '2026-12-09T13:00:00Z' });
  const body = await response.json();
  return {
    status: response.status,
    pass: response.status === 400 && body.code === 'appointment_selection_required' && !cleanerProfileWrite(context),
  };
});

await check('ONBOARD-CLOSURES', 'A cleaner submits a holiday or weekend time from a stale calendar', 'Hide closed days and reject the selection before saving', async () => {
  const context = cleanerOnboardingContext();
  context.state.now = '2026-12-21T08:00:00Z';
  const { days, slots } = await getInterviewAvailability(context);
  const closed = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-09', '2027-01-10'];
  for (const date of closed) {
    const response = await submitCleanerApplication(context, { interview_scheduled_at: date + 'T11:00:00Z' });
    if (response.status !== 409 || (await response.json()).code !== 'appointment_selection_required') {
      return { date, status: response.status, pass: false };
    }
  }
  return {
    pass: !cleanerProfileWrite(context) &&
      days.every(day => !closed.includes(day.date)) &&
      slots.every(slot => !closed.includes(slot.startsAt.slice(0, 10))) &&
      ['2026-12-28', '2026-12-29', '2026-12-30', '2027-01-04'].every(date => days.some(day => day.date === date)),
  };
});

await check('ONBOARD-07', 'Saving work preferences fails during submission', 'Keep the application open for an intact retry', async () => {
  const context = cleanerOnboardingContext([{ cleaner_id: U, created_at: '2026-12-07T14:00:00Z', score: 9, total: 12, passed: true, answers: { arrival: 1 } }]);
  context.state.failWorkPreferences = true;
  const first = await submitCleanerApplication(context);
  const stillDraft = !context.state.cleaner.onboarding_complete && !cleanerProfileWrite(context);
  context.state.failWorkPreferences = false;
  const second = await submitCleanerApplication(context);
  return {
    failedStatus: first.status, retryStatus: second.status,
    pass: first.status === 503 && stillDraft && second.ok && context.state.cleaner.onboarding_complete &&
      context.state.savedPreferences.services.includes('regular') && context.state.savedPreferences.areas[0].postcode_prefix === 'B3',
  };
});

await check('ONBOARD-08', 'The cleaner loses the first success response and retries', 'Return the same application reference without writing a second submission', async () => {
  const context = cleanerOnboardingContext([{ cleaner_id: U, created_at: '2026-12-07T14:00:00Z', score: 9, total: 12, passed: true, answers: { arrival: 1 } }]);
  const first = await submitCleanerApplication(context);
  const writesAfterFirst = context.state.writes.length;
  const second = await submitCleanerApplication(context, { interview_scheduled_at: null });
  const firstReceipt = await first.json();
  const secondReceipt = await second.json();
  return {
    firstStatus: first.status, retryStatus: second.status,
    pass: first.ok && second.ok && Boolean(firstReceipt.application_reference) &&
      firstReceipt.application_reference === secondReceipt.application_reference &&
      firstReceipt.interview_scheduled_at === secondReceipt.interview_scheduled_at &&
      context.state.writes.length === writesAfterFirst,
  };
});

const taxReferenceExam = { cleaner_id: U, created_at: '2026-12-07T14:00:00Z', score: 9, total: 12, passed: true, answers: { arrival: 1 } };

await check('ONBOARD-TAX-01', 'A new cleaner submits HMRC proof as their sole tax reference', 'Save the UTR proof for review without an NI number', async () => {
  const context = cleanerOnboardingContext([taxReferenceExam]);
  const proof = U + '/utr-proof.pdf';
  const response = await submitCleanerApplication(context, {
    national_insurance_number: '', tax_reference_method: 'utr',
    utr_document_url: proof, utr_clarity_confirmed: true,
  });
  const saved = cleanerProfileWrite(context);
  return { status: response.status, pass: response.ok && saved?.national_insurance_number === null &&
    saved.utr_document_url === proof && saved.utr_document_status === 'pending' && saved.utr_path === 'have' };
});

await check('ONBOARD-TAX-05', 'A cleaner enters a UTR with HMRC proof', 'Keep leading zeroes and require proof review', async () => {
  const context = cleanerOnboardingContext([taxReferenceExam]);
  const proof = U + '/utr-proof.pdf';
  const response = await submitCleanerApplication(context, {
    tax_reference_method: 'utr', utr_number: '01234 56789',
    utr_document_url: proof, utr_clarity_confirmed: true,
  });
  const saved = cleanerProfileWrite(context);
  return { status: response.status, pass: response.ok && saved?.utr_number === '0123456789' &&
    saved.national_insurance_number === null && saved.utr_document_url === proof &&
    saved.utr_document_status === 'pending' && saved.utr_verified === false };
});

await check('ONBOARD-TAX-06', 'A cleaner mistypes their UTR', 'Reject invalid values without truncating or discarding them', async () => {
  for (const utr_number of ['01234', '01234567890', '0123A456789']) {
    const context = cleanerOnboardingContext([taxReferenceExam]);
    const response = await submitCleanerApplication(context, {
      tax_reference_method: 'utr', utr_number, utr_document_url: U + '/utr-proof.pdf', utr_clarity_confirmed: true,
    });
    if (response.status !== 400 || (await response.json()).field !== 'utr_number' || cleanerProfileWrite(context)) {
      return { status: response.status, pass: false };
    }
  }
  return { status: 400, pass: true };
});

await check('ONBOARD-TAX-02', 'A draft switches from UTR proof to NI', 'Save only the selected NI reference', async () => {
  const context = cleanerOnboardingContext([taxReferenceExam]);
  const response = await submitCleanerApplication(context, {
    tax_reference_method: 'ni', utr_path: 'have', utr_document_url: U + '/old-utr.pdf',
    utr_clarity_confirmed: true, utr_number: '1234567890',
  });
  const saved = cleanerProfileWrite(context);
  return { status: response.status, pass: response.ok && saved?.national_insurance_number === 'JG103759A' &&
    saved.utr_document_url === null && saved.utr_number === null && saved.utr_document_status === 'missing' };
});

await check('ONBOARD-TAX-03', 'The selected UTR evidence is missing, unconfirmed or belongs to another account', 'Keep the draft open and point to the UTR field', async () => {
  const context = cleanerOnboardingContext([taxReferenceExam]);
  const responses = [];
  for (const [document, confirmed, field] of [
    ['[]', true, 'utr_document_url'],
    [U + '/utr-proof.pdf', false, 'utr_clarity_confirmed'],
    [other + '/utr-proof.pdf', true, 'utr_document_url'],
  ]) {
    const response = await submitCleanerApplication(context, {
      tax_reference_method: 'utr', utr_document_url: document, utr_clarity_confirmed: confirmed,
    });
    responses.push(response.status === 400 && (await response.json()).field === field);
  }
  return { pass: responses.every(Boolean) && !cleanerProfileWrite(context) };
});

await check('ONBOARD-TAX-04', 'An already submitted cleaner has a verified UTR from the old flow', 'Return their receipt and keep the original review', async () => {
  const context = cleanerOnboardingContext();
  Object.assign(context.state.cleaner, {
    onboarding_complete: true, application_reference: 'QA-LEGACY', national_insurance_number: null,
    utr_path: 'have', utr_number: '1234567890', utr_document_url: U + '/legacy.pdf', utr_document_status: 'verified',
  });
  const response = await submitCleanerApplication(context, { tax_reference_method: 'ni' });
  return { status: response.status, pass: response.ok && (await response.json()).application_reference === 'QA-LEGACY' &&
    !cleanerProfileWrite(context) && context.state.cleaner.utr_document_status === 'verified' &&
    context.state.cleaner.utr_document_url === U + '/legacy.pdf' && context.state.cleaner.national_insurance_number === null };
});

await check('ONBOARD-ID', 'Replace a pending ID with both sides', 'Confirm only stored pages and record submission without filenames', async () => {
  const context = cleanerOnboardingContext();
  Object.assign(context.state.cleaner, { onboarding_complete: true, id_document_url: U+'/old.pdf', id_document_status: 'pending' });
  const { POST } = context.load('app/api/cleaner/documents/route.ts');
  const names = ['id-replacement-1797000000000-1-front.jpg', 'id-replacement-1797000000000-2-back.jpg'];
  const paths = names.map(name => U + '/' + name);
  const send = () => POST(new Request('https://qa.invalid/api/cleaner/documents', {
    method: 'POST', body: JSON.stringify({ kind: 'id', paths }),
  }));
  context.state.storedFiles = names.slice(0,1);
  const missing = await send();
  const unchanged = !cleanerProfileWrite(context);
  context.state.storedFiles = names;
  const response = await send();
  const saved = cleanerProfileWrite(context);
  const receipt = await response.json();
  const event = context.state.writes.find(w => w.table === 'user_activity_events')?.value;
  return { status: response.status, pass: missing.status === 400 && unchanged && response.ok &&
    saved?.id_document_status === 'pending' && saved?.id_document_url === JSON.stringify(paths) &&
    receipt.receipts.map(file=>file.name).join(',') === 'front.jpg,back.jpg' &&
    event?.event_name === 'cleaner_document_submitted' && event.user_id === U && !JSON.stringify(event).includes('.jpg') };
});

await check('ONBOARD-LOG', 'Record a failed ID upload', 'Only accept safe details for the signed-in cleaner', async () => {
  const context = cleanerOnboardingContext();
  const { POST } = context.load('app/api/activity/route.ts');
  const metadata = { kind: 'id', action: 'failed', stage: 'storage', source: 'profile' };
  const send = (extra, eventName = 'cleaner_upload_activity') => POST(new Request('https://qa.invalid/api/activity', {
    method: 'POST', body: JSON.stringify({ eventName, metadata: {...metadata, ...extra}, path: '/personal.pdf' }),
  }));
  const invalid = await send({name: 'personal.pdf'});
  const forged = await send({}, 'cleaner_document_submitted');
  const valid = await send({});
  const events = context.state.writes.filter(w => w.table === 'user_activity_events');
  return { status: valid.status, pass: invalid.status === 400 && forged.status === 400 && valid.ok &&
    events.length === 1 && events[0].value.user_id === U && events[0].value.metadata.stage === 'storage' &&
    events[0].value.path === '/cleaner/profile' && !JSON.stringify(events).includes('personal.pdf') };
});

await check('ONBOARD-09', 'The cleaner replaces a rejected headshot after submission', 'The replacement goes back to review and other checks keep their status', async () => {
  const context = cleanerOnboardingContext();
  Object.assign(context.state.cleaner, { onboarding_complete: true, headshot_status: 'rejected', id_document_status: 'verified' });
  const { POST } = context.load('app/api/cleaner/documents/route.ts');
  const response = await POST(new Request('https://qa.invalid/api/cleaner/documents', {
    method: 'POST', body: JSON.stringify({ kind: 'headshot', paths: [U + '/replacement.jpg'] }),
  }));
  const saved = cleanerProfileWrite(context);
  return {
    status: response.status,
    pass: response.ok && saved?.headshot_status === 'pending' && saved?.headshot_url.endsWith('/avatars/' + U + '/replacement.jpg') &&
      !Object.hasOwn(saved, 'id_document_status'),
  };
});

await check('ONBOARD-10', 'Cleaner opens payout setup before approval and retries after approval', 'Require approval and reuse account creation after a failed save', async () => {
  const context = cleanerOnboardingContext();
  Object.assign(context.state.cleaner, { onboarding_complete: true, status: 'pending' });
  const creationKeys = [];
  context.stubs['@/lib/stripe/cleaner-connect'] = {
    buildCleanerExpressAccountCreateParams: (input) => input,
    isBankFocusedConnectAccount: () => true,
  };
  context.stubs['@/lib/stripe/server'] = { getStripe: () => ({
    accounts: { create: async (_, options) => {
      creationKeys.push(options.idempotencyKey);
      return { id: 'acct_qa', details_submitted: false, payouts_enabled: false };
    } },
    accountSessions: { create: async ({ account }) => ({ client_secret: account === 'acct_qa' ? 'synthetic-only' : null }) },
  }) };
  const { POST } = context.load('app/api/cleaner/stripe-connect/route.ts');
  const request = () => new Request('https://qa.invalid/api/cleaner/stripe-connect', { method: 'POST' });
  const pending = await POST(request());
  context.state.cleaner.status = 'certified';
  context.state.failStripeLink = true;
  const failed = await POST(request());
  context.state.failStripeLink = false;
  const retried = await POST(request());
  return {
    pendingStatus: pending.status, failedStatus: failed.status, retryStatus: retried.status,
    pass: pending.status === 403 && failed.status === 503 && !(await failed.json()).clientSecret &&
      retried.ok && (await retried.json()).clientSecret === 'synthetic-only' &&
      creationKeys.length === 2 && creationKeys[0] === creationKeys[1] && Boolean(creationKeys[0]),
  };
});

await check('CHECKOUT-01', 'Eight-hour visit starts late and has an old premature alert', 'Remind 30 minutes after its expected finish and send one admin alert two hours after it', async () => {
  const context = setup();
  const visit = {
    id: B, cleaner_id: U, status: 'in_progress',
    scheduled_date: '2026-12-12', scheduled_start_time: '14:00:00',
    actual_start_time: '2026-12-12T14:31:00Z', estimated_duration_hours: 8,
    actual_end_time: null, cleaner_marked_complete_at: null,
  };
  const events = [{ decision: 'checkout_overdue_alert', created_at: '2026-12-12T18:00:00Z' }];
  const alerts = [];
  context.stubs['date-fns'] = native('date-fns');
  context.stubs['@/lib/matching/emergency-list'] = {};
  context.stubs['@/lib/cron/record-run'] = { runCronJob: async (_request, _id, work) => work() };
  context.stubs['@/lib/notifications/cleaner-day-of'] = { notifyCleanerDayOf: async () => alerts.push('cleaner') };
  context.stubs['@/lib/notifications/admin'] = { alertAdmins: async (type) => alerts.push(type) };
  context.stubs['@/lib/supabase/admin'] = {
    createAdminClient: () => ({
      from(table) {
        let checkoutQuery = false;
        const chain = {};
        for (const method of ['select', 'eq', 'in', 'gte', 'lte', 'is', 'limit']) chain[method] = () => chain;
        chain.or = () => { checkoutQuery = true; return chain; };
        chain.insert = (row) => {
          events.push({ decision: row.decision, created_at: context.state.now });
          return Promise.resolve({ error: null });
        };
        chain.then = (resolve) => resolve({
          data: table === 'matching_decisions' ? events.slice() : checkoutQuery ? [visit] : [],
          error: null,
        });
        return chain;
      },
    }),
  };
  const route = context.load('app/api/cron/confirmation-gates/route.ts');
  const run = async (time) => {
    context.state.now = time;
    return route.GET(new Request('https://qa.invalid/api/cron/confirmation-gates'));
  };
  const early = await run('2026-12-12T18:00:00Z');
  const reminder = await run('2026-12-12T23:01:00Z');
  const beforeOverdue = await run('2026-12-13T00:30:59Z');
  const overdue = await run('2026-12-13T00:31:00Z');
  const retry = await run('2026-12-13T00:41:00Z');
  visit.actual_end_time = '2026-12-13T00:42:00Z';
  events.length = 0;
  const completed = await run('2026-12-13T00:51:00Z');
  return {
    alerts,
    pass: early.checkoutReminders === 0 && early.checkoutAlerts === 0 &&
      reminder.checkoutReminders === 1 && reminder.checkoutAlerts === 0 &&
      beforeOverdue.checkoutAlerts === 0 && overdue.checkoutAlerts === 1 &&
      retry.checkoutAlerts === 0 && completed.checkoutAlerts === 0 &&
      alerts.join(',') === 'cleaner,checkout_overdue',
  };
});

await check('ISO-01','Valid customer booking','Accepted once',async()=>{const c=setup();const r=await book(c);return {...r,bookings:c.state.bookings.length,pass:r.status===200&&c.state.bookings.length===1};});
await check('PAY-01', 'Deep clean with products and equipment', 'Cleaner earns £37 for two hours (£15 deep rate + £1.50 products + £2 equipment an hour, 19 Dec 2026 pricing)', async () => {
  const context = setup();
  const deepClean = {
    ...payload,
    cleaningStandard: 'comprehensive',
    selectedAddOns: ['cleaning_products', 'cleaning_equipment'],
    serviceType: 'deep_clean',
  };
  const quotation = await quote(context, deepClean);
  const booking = await book(context, deepClean);
  const saved = context.state.bookings[0];
  return {
    quoteStatus: quotation.status,
    bookingStatus: booking.status,
    cleanerPay: saved?.amount_cleaner,
    customerTotal: saved?.amount_total,
    pass:
      quotation.status === 200 &&
      booking.status === 200 &&
      saved?.amount_cleaner === 3700 &&
      saved?.amount_total === quotation.body.amount &&
      saved?.amount_platform === saved.amount_total - 3700,
  };
});
await check('PAY-02', 'Equipment on home cleaning and moving bookings', 'Equipment adds £3 per hour on every service (19 Dec 2026 pricing), with the product charge preserved', async () => {
  const cases = [
    { serviceType: 'regular', serviceCategory: 'residential', equipment: 600 },
    { serviceType: 'deep_clean', serviceCategory: 'residential', equipment: 600 },
    { serviceType: 'end_of_tenancy', serviceCategory: 'moving_home', equipment: 600 },
    { serviceType: 'move_in', serviceCategory: 'moving_home', equipment: 600 },
  ];
  const rates = [];
  for (const entry of cases) {
    const context = setup();
    const options = {
      ...payload,
      serviceType: entry.serviceType,
      serviceCategory: entry.serviceCategory,
    };
    const labour = await quote(context, { ...options, selectedAddOns: [] });
    const products = await quote(context, { ...options, selectedAddOns: ['cleaning_products'] });
    const supplies = { ...options, selectedAddOns: ['cleaning_products', 'cleaning_equipment'] };
    const price = await quote(context, supplies);
    const booking = await book(context, supplies);
    const productAmount = products.body.amount - labour.body.amount;
    const equipmentAmount = price.body.amount - products.body.amount;
    rates.push({
      serviceType: entry.serviceType,
      productAmount,
      equipmentAmount,
      pass: labour.status === 200 && products.status === 200 && price.status === 200 &&
        booking.status === 200 && productAmount === 400 && equipmentAmount === entry.equipment &&
        context.state.bookings[0]?.amount_total === price.body.amount,
    });
  }
  // Move-out now shares the move-in checkout option. Older records use move_out.
  const { DEFAULT_SERVICE_PRICING, equipmentSupplyFromPricing } = setup().load('lib/customer/pricing-config.ts');
  const legacyMoveOutRate = equipmentSupplyFromPricing(DEFAULT_SERVICE_PRICING, 'move_out');
  return { rates, legacyMoveOutRate, pass: rates.every((rate) => rate.pass) && legacyMoveOutRate === 300 };
});
await check('ISO-02','Retry identical confirmed setup intent','No duplicate booking',async()=>{const c=setup();await book(c);const r=await book(c);return {...r,bookings:c.state.bookings.length,pass:r.status===200&&r.body.reused===true&&c.state.bookings.length===1};});
await check('ISO-03','Unauthenticated booking submission','401 and no booking',async()=>{const c=setup({unauthenticated:true});const r=await book(c);return {...r,pass:r.status===401&&c.state.bookings.length===0};});
await check('M01-01','Customer picks a past cleaner at checkout but the old "same cleaner" flag is still off','The chosen cleaner is kept on the booking',async()=>{
  const C='11111111-1111-4111-8111-111111111111';
  const c=setup({bookings:[{id:'past-visit',customer_id:U,cleaner_id:C,status:'completed'}]});
  const r=await book(c,{preferSameCleaner:false,preferredCleanerId:C});
  const created=c.state.bookings.find(row=>row.id===B);
  return {status:r.status,preferred:created?.preferred_cleaner_id,prefer:created?.prefer_same_cleaner,pass:r.status===200&&created?.preferred_cleaner_id===C&&created?.prefer_same_cleaner===true};
});
await check('M01-02','Customer asks for a cleaner they have never booked','Refuse with a clear message instead of silently matching someone else',async()=>{
  const C='22222222-2222-4222-8222-222222222222';
  const c=setup();
  const r=await book(c,{preferSameCleaner:true,preferredCleanerId:C});
  return {status:r.status,code:r.body?.code,bookings:c.state.bookings.length,pass:r.status===409&&r.body?.code==='preferred_cleaner_unknown'&&c.state.bookings.length===0};
});
await check('ISO-04','Cleaner account tries customer booking','403 and no booking',async()=>{const c=setup();c.state.profile.role='cleaner';const r=await book(c);return {...r,pass:r.status===403&&c.state.bookings.length===0};});
await check('ISO-05','Restricted customer tries booking','403 and no booking',async()=>{const c=setup();c.state.profile.restricted_at='2026-12-01';const r=await book(c);return {...r,pass:r.status===403&&c.state.bookings.length===0};});
await check('ISO-06','Setup intent belongs to another customer','Rejected',async()=>{const c=setup();c.state.metadata.supabase_user_id=other;const r=await book(c);return {...r,pass:r.status===400&&c.state.bookings.length===0};});
await check('ISO-07','Change add-ons after card confirmation','Rejected',async()=>{const c=setup();const r=await book(c,{selectedAddOns:['oven']});return {...r,pass:r.status===400&&c.state.bookings.length===0};});
await check('ISO-08','Increase two-hour quote to twelve hours before final booking','Reject or recalculate quote',async()=>{const c=setup();const r=await book(c,{estimatedDurationHours:12});return {...r,saved:c.state.bookings.map(b=>({hours:b.estimated_duration_hours,amountPence:b.amount_total})),pass:c.state.bookings.length===0};});
await check('ISO-09','Change confirmed quote date into the past','Reject stale/past date',async()=>{const c=setup();const r=await book(c,{scheduledDate:'2020-01-01'});return {...r,saved:c.state.bookings.map(b=>({date:b.scheduled_date,amountPence:b.amount_total})),pass:c.state.bookings.length===0};});
await check('ISO-10','Analytics fails after booking was committed','Customer still receives booking success',async()=>{const c=setup({failActivity:true});const r=await book(c);return {...r,bookings:c.state.bookings.length,pass:r.status===200&&c.state.bookings.length===1};});
await check('ISO-11','Admin edits draft to 13 hours using offered duration','Admin and checkout enforce same maximum',async()=>{const adminSchema=extractInitializer('app/api/admin/booking-drafts/[id]/route.ts','schema',{bookingDurationSchema:setup().load('lib/bookings/duration.ts').bookingDurationSchema});const c=setup();const checkout=c.load('lib/customer/booking-schema.ts').bookingDraftSchema;const adminInput={addOns:[],addressId:A,bathrooms:1,bedrooms:1,cleaningStandard:'essential',durationHours:13,frequency:'once',notify:false,scheduledDate:'2027-01-15',scheduledTime:'09:00',specialInstructions:''};const adminOk=adminSchema.safeParse(adminInput).success;const r=checkout.safeParse({...payload,estimatedDurationHours:13});return {adminAccepted:adminOk,checkoutAccepted:r.success,checkoutError:r.success?null:r.error.issues[0].message,pass:!adminOk||r.success};});
await check('ISO-14','Summer booking: 15 June 09:00 UK vs 13 June 08:30 UTC','47.5 hours remain',async()=>{const f=setup().load('lib/bookings/lead-time.ts').hoursFromNow;const h=f('2027-06-15','09:00',new Date('2027-06-13T08:30:00Z'));return {hours:h,pass:h===47.5};});
await check('ISO-16','Winter lead-time control','48.5 hours remain',async()=>{const f=setup().load('lib/bookings/lead-time.ts').hoursFromNow;const h=f('2027-01-15','09:00',new Date('2027-01-13T08:30:00Z'));return {hours:h,pass:h===48.5};});
await check('ISO-17','Impossible booking clock 29:90','Invalid clock rejected by request schema',async()=>{const r=setup().load('lib/customer/booking-schema.ts').bookingDraftSchema.safeParse({...payload,scheduledTime:'29:90'});return {accepted:r.success,pass:!r.success};});
await check('ISO-18','Impossible date 30 February','Invalid date rejected by request schema',async()=>{const r=setup().load('lib/customer/booking-schema.ts').bookingDraftSchema.safeParse({...payload,scheduledDate:'2027-02-30'});return {accepted:r.success,pass:!r.success};});
await check('ISO-19','Redirect after login to /\\qa.invalid','Remain on Mundoria',async()=>{const f=setup().load('lib/auth/redirects.ts').safeRedirectPath;const candidate='/\\qa.invalid';const result=f(candidate,'/dashboard');const target=new URL(result,'https://www.mundoria.co.uk');return {sanitized:result,target:target.origin,pass:target.origin==='https://www.mundoria.co.uk'};});
await check('ISO-20','Protocol-relative redirect //qa.invalid','Remain on Mundoria',async()=>{const f=setup().load('lib/auth/redirects.ts').safeRedirectPath;const result=f('//qa.invalid','/dashboard');return {sanitized:result,pass:result==='/dashboard'};});
await check('ISO-26','Guest resume sent to checkout','Remaps into authentication gate',async()=>{const f=setup().load('lib/customer/booking-flow.ts').resolveFlowStepIndex;const steps=['address','date','auth'];const i=f(steps,'checkout');return {step:steps[i],pass:steps[i]==='auth'};});
await check('ISO-27','Authenticated return to former auth step','Remaps into checkout',async()=>{const f=setup().load('lib/customer/booking-flow.ts').resolveFlowStepIndex;const steps=['address','date','checkout'];const i=f(steps,'auth');return {step:steps[i],pass:steps[i]==='checkout'};});
await check('ISO-28','Signed-out admin-prepared draft: refresh after successful resume','Prepared address and short-notice permission survive refresh',async()=>{
    const c=setup({draft:{user_id:U,prepared_by:other,current_step:'checkout',completed_at:null,draft:{...payload,guestAddress:null}}});
    const page=c.load('app/booking/new/page.tsx').default;
    const first=(await page({searchParams:{draft:'synthetic-token',step:'auth'}})).props;
    const source=fs.readFileSync(path.join(root,'components/customer/booking-wizard.tsx'),'utf8');
    const tree=ts.createSourceFile('wizard.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    let effect;
    function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(tree)==='useEffect'&&node.arguments[0]?.getText(tree).includes('setPreparedResume(Boolean(result.preparedByAdmin))'))effect=node.arguments[0].getText(tree);ts.forEachChild(node,visit);}
    visit(tree);if(!effect)throw new Error('Resume effect not found');
    let finalUrl='';
    const flow=c.load('lib/customer/booking-flow.ts');
    const scope={hydrated:true,URLSearchParams,window:{location:{search:'?draft=synthetic-token&step=auth',pathname:'/booking/new'},history:{state:null,replaceState:(_a,_b,url)=>{finalUrl=url;}}},fetch:async()=>({ok:true,json:async()=>({draft:c.state.draft.draft,preparedByAdmin:true,currentStep:'checkout',resumeToken:'synthetic-token'})}),setPreparedResume:()=>{},writeDraftResumeToken:()=>{},setDraftResumeToken:()=>{},setDraft:()=>{},blankDraft:{},isBookingFlowStepId:flow.isBookingFlowStepId,resolveFlowStepIndex:flow.resolveFlowStepIndex,flowStepsRef:{current:['address','date','auth']},historyWriteModeRef:{current:''},setStepIndex:()=>{}};
    const compiled=ts.transpileModule('const callback = '+effect+'; callback();',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    vm.runInNewContext(compiled,scope);
    for(let i=0;i<6;i++)await Promise.resolve();
    const query=Object.fromEntries(new URL(finalUrl,'https://qa.invalid').searchParams);
    const reloaded=(await page({searchParams:query})).props;
    return {before:{addresses:first.initialAddresses.length,prepared:first.resumePrepared},urlAfterResume:finalUrl,afterRefresh:{addresses:reloaded.initialAddresses.length,prepared:reloaded.resumePrepared},pass:reloaded.initialAddresses.length===first.initialAddresses.length&&reloaded.resumePrepared===first.resumePrepared};
  });
await check('ISO-34','Closed customer account tries booking','403 and no booking',async()=>{const c=setup();c.state.profile.closed_at='2026-12-01';const r=await book(c);return {...r,pass:r.status===403&&c.state.bookings.length===0};});
await check('ISO-35','Customer uses another customer address','Rejected and no booking',async()=>{const c=setup();c.state.address.customer_id=other;const r=await book(c);return {...r,pass:r.status>=400&&c.state.bookings.length===0};});
await check('ISO-36','Change quoted service before final booking','Rejected and no booking',async()=>{const c=setup();const r=await book(c,{serviceType:'deep_clean'});return {...r,pass:r.status>=400&&c.state.bookings.length===0};});
await check('ISO-37','Change quoted cleaning standard before final booking','Rejected and no booking',async()=>{const c=setup();const r=await book(c,{cleaningStandard:'comprehensive'});return {...r,pass:r.status>=400&&c.state.bookings.length===0};});
const sameDay={...payload,scheduledDate:'2026-12-08',scheduledTime:'15:00',resumeToken:'synthetic-resume-token-123456'};
function preparedContext(overrides={}) {
 const c=setup();
 c.state.draft={id:'draft_qa',user_id:U,prepared_by:other,completed_at:null,resume_token:sameDay.resumeToken,draft:{...sameDay,adminApprovedSchedule:{scheduledDate:sameDay.scheduledDate,scheduledTime:sameDay.scheduledTime}},...overrides};
 c.state.metadata={...c.state.metadata,scheduled_date:sameDay.scheduledDate,scheduled_time:sameDay.scheduledTime};
 return c;
}
async function quote(c,input){const response=await c.load('app/api/bookings/payment-intent/route.ts').POST(new Request('https://qa.invalid/api/bookings/payment-intent',{method:'POST',body:JSON.stringify(input)}));return {status:response.status,body:await response.json()};}
await check('HANDOVER-01','Same-day admin booking, card setup then final confirmation','One booking, approved slot retained',async()=>{const c=preparedContext();const q=await quote(c,sameDay);const r=await book(c,sameDay);return {quote:q,status:r.status,bookings:c.state.bookings.length,pass:q.status===200&&r.status===200&&c.state.bookings.length===1};});
await check('HANDOVER-02','Ordinary customer requests same-day setup','400 before card setup',async()=>{const c=setup();const r=await quote(c,{...sameDay,resumeToken:undefined});return {...r,pass:r.status===400&&/48 hours/.test(r.body.error)};});
await check('HANDOVER-03','Another customer uses the prepared token','Short-notice setup refused',async()=>{const c=preparedContext({user_id:other});const r=await quote(c,sameDay);return {...r,pass:r.status===400};});
await check('HANDOVER-04','Customer changes admin-approved short-notice time','Short-notice setup refused',async()=>{const c=preparedContext();const r=await quote(c,{...sameDay,scheduledTime:'16:00'});return {...r,pass:r.status===400};});
await check('HANDOVER-05','Same-day final confirmation without admin approval','No booking created',async()=>{const c=preparedContext({prepared_by:null});const r=await book(c,sameDay);return {...r,pass:r.status===400&&c.state.bookings.length===0};});
await check('HANDOVER-06','Prepared booking starts in the past','Refused even with approval',async()=>{const c=preparedContext();c.state.now='2026-12-08T16:00:00Z';const r=await quote(c,sameDay);return {...r,pass:r.status===400&&/future/.test(r.body.error)};});
await check('HANDOVER-07','Confirm same-day booking again after draft completed','Existing booking returned; no duplicate',async()=>{const c=preparedContext();await book(c,sameDay);c.state.draft.completed_at='2026-12-08T12:01:00Z';const r=await book(c,sameDay);return {...r,bookings:c.state.bookings.length,pass:r.status===200&&r.body.reused===true&&c.state.bookings.length===1};});
await check('HANDOVER-08','Expired password-setup callback','Fresh reset route keeps original booking',async()=>{const c=setup({authError:'expired'});const next='/update-password?next='+encodeURIComponent('/booking/new?draft=synthetic-resume-token-123456');const r=await c.load('app/auth/callback/route.ts').POST(new Request('https://qa.invalid/auth/callback',{method:'POST',body:new URLSearchParams({token_hash:'synthetic',type:'recovery',next})}));const target=new URL(r.headers.get('location'));return {status:r.status,path:target.pathname,returnTo:target.searchParams.get('redirectTo'),pass:r.status===303&&target.pathname==='/forgot-password'&&target.searchParams.get('redirectTo')==='/booking/new?draft=synthetic-resume-token-123456'};});
await check('HANDOVER-09','Reused sign-in token callback','Sign-in route keeps original booking',async()=>{const c=setup({authError:'already used'});const next='/booking/new?step=checkout&draft=synthetic-resume-token-123456';const r=await c.load('app/auth/callback/route.ts').POST(new Request('https://qa.invalid/auth/callback',{method:'POST',body:new URLSearchParams({token_hash:'synthetic',type:'magiclink',next})}));const target=new URL(r.headers.get('location'));return {status:r.status,path:target.pathname,pass:r.status===303&&target.pathname==='/login'&&target.searchParams.get('redirectTo')===next};});
await check('HANDOVER-10','Successful email confirmation callback','Continue at checkout with original token',async()=>{const c=setup();const next='/booking/new?step=checkout&draft=synthetic-resume-token-123456';const r=await c.load('app/auth/callback/route.ts').POST(new Request('https://qa.invalid/auth/callback',{method:'POST',body:new URLSearchParams({token_hash:'synthetic',type:'magiclink',next})}));return {status:r.status,path:r.headers.get('location'),pass:r.status===303&&r.headers.get('location')==='https://qa.invalid'+next};});
await check('HANDOVER-11','Another signed-in customer claims prepared draft','No ownership update',async()=>{const c=preparedContext({user_id:other});delete c.stubs['@/lib/bookings/drafts'];const r=await c.load('lib/bookings/drafts.ts').claimBookingDraftForUser(sameDay.resumeToken,U);return {claimed:Boolean(r),writes:c.state.writes.length,pass:!r&&c.state.writes.length===0};});
await check('HANDOVER-12','Another signed-in customer autosaves prepared draft','No ownership update',async()=>{const c=preparedContext({user_id:other});delete c.stubs['@/lib/bookings/drafts'];let error;try{await c.load('lib/bookings/drafts.ts').upsertBookingDraftLead({draft:sameDay,email:'qa@seed.mundoria.local',resumeToken:sameDay.resumeToken,userId:U});}catch(e){error=e.message;}return {error,writes:c.state.writes.length,pass:Boolean(error)&&c.state.writes.length===0};});
await check('HANDOVER-13','Continuation opens with blocked browser storage','Server draft and auth step restore without local data',async()=>{
 const relative='components/customer/booking-wizard.tsx';const source=fs.readFileSync(path.join(root,relative),'utf8');const tree=ts.createSourceFile(relative,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let effect;
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(tree)==='useEffect'&&node.arguments[0]?.getText(tree).includes('if (!fresh && resumeToken && initialDraft)'))effect=node.arguments[0].getText(tree);ts.forEachChild(node,visit);}visit(tree);
 if(!effect)throw Error('Hydration effect missing');
 const c=preparedContext();const flow=c.load('lib/customer/booking-flow.ts');const state={};
 const scope={URLSearchParams,allowBookingPersist:false,persistBookingRef:{current:false},fresh:false,resumeToken:sameDay.resumeToken,initialDraft:sameDay,resumePrepared:true,blankDraft:extractInitializer(relative,'blankDraft'),getFlowSteps:flow.getFlowSteps,resolveFlowStepIndex:flow.resolveFlowStepIndex,entryLock:undefined,knownCleaners:[],userId:null,window:{location:{search:'?step=auth&draft='+sameDay.resumeToken},localStorage:{getItem:()=>{throw Error('storage blocked');},setItem:()=>{throw Error('storage blocked');}}},setDraft:value=>{state.draft=value;},setPreparedResume:value=>{state.prepared=value;},setDraftResumeToken:value=>{state.token=value;},setStepIndex:value=>{state.step=value;},setAuthMode:()=>{},setAuthVerifyPending:()=>{},setAuthError:()=>{},writeDraftResumeToken:()=>{},setHydrated:value=>{state.hydrated=value;}};
 vm.runInNewContext(ts.transpileModule('const run='+effect+';run();',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,scope);
 const steps=flow.getFlowSteps({...scope.blankDraft,...sameDay},{entryLock:undefined,includeCleanerChoice:false,signedIn:false});
 return {prepared:state.prepared,tokenRetained:state.token===sameDay.resumeToken,addressId:state.draft.addressId,step:steps[state.step],pass:state.hydrated&&state.prepared&&state.draft.addressId===A&&state.draft.scheduledTime==='15:00'&&steps[state.step]==='auth'};
});
for (const [id, entry] of [['AUTH-RETURN-01', '?fresh=1&service=regular'], ['AUTH-RETURN-02', '?category=residential'], ['AUTH-RETURN-03', '?service=regular&postcode=BS3+1AA&quoteAddress=1&returnTo=%2Fbook-2-get-1-free']]) {
await check(id,'Sign in at the account step after opening '+entry,'Page refresh keeps the booking and lands on checkout',async()=>{
 const relative='components/customer/booking-wizard.tsx';const source=fs.readFileSync(path.join(root,relative),'utf8');const tree=ts.createSourceFile(relative,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let effect;
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(tree)==='useEffect'&&node.arguments[0]?.getText(tree).includes('if (!fresh && resumeToken && initialDraft)'))effect=node.arguments[0].getText(tree);ts.forEachChild(node,visit);}visit(tree);
 if(!effect)throw Error('Hydration effect missing');
 const c=preparedContext();const flow=c.load('lib/customer/booking-flow.ts');const state={};
 const blankDraft=extractInitializer(relative,'blankDraft');
 const saved={...blankDraft,serviceCategory:'residential',serviceType:'regular',estimatedDurationHours:3,numBedrooms:2,numBathrooms:1,scheduledDate:'2027-01-15',scheduledTime:'10:00',frequencyChosen:true,isRecurring:true,recurrencePattern:'weekly',guestAddress:{address_line_1:'1 QA Street',city:'Bristol',postcode:'BS3 1AA'}};
 const local=new Map([['mundoria-booking-draft-v2',JSON.stringify(saved)],['mundoria-booking-step-v5','checkout']]);
 const session=new Map([['mundoria-booking-auth-return','1']]);
 const seed=entry.includes('service=')?{serviceCategory:'residential',serviceType:'regular',frequencyChosen:false,isRecurring:false,recurrencePattern:null}:{serviceCategory:'residential',serviceType:null,frequencyChosen:false,isRecurring:false,recurrencePattern:null};
 const noop=()=>{};
 const scope={URL,URLSearchParams,JSON,Number,Boolean,allowBookingPersist:false,persistBookingRef:{current:false},returningFromAuthRef:{current:null},fresh:entry.includes('fresh=1'),initialPostcode:new URLSearchParams(entry).get('postcode'),resumeToken:null,initialDraft:seed,resumePrepared:false,blankDraft,getFlowSteps:flow.getFlowSteps,resolveFlowStepIndex:flow.resolveFlowStepIndex,isBookingFlowStepId:flow.isBookingFlowStepId,isoDateOrEmpty:v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v:'',defaultServiceForCategory:()=>'regular',entryLock:entry.includes('service=')?'service':'category',knownCleaners:[],previousCleaner:null,customerEmail:'qa@seed.mundoria.local',userId:U,
  BOOKING_DRAFT_KEY:'mundoria-booking-draft-v2',BOOKING_STEP_KEY:'mundoria-booking-step-v5',
  hasBookingAuthReturn:()=>session.get('mundoria-booking-auth-return')==='1',clearBookingAuthReturn:()=>session.delete('mundoria-booking-auth-return'),
  readStoredAddressFields:()=>({addressId:null,guestAddress:saved.guestAddress}),clearBookingStorage:()=>{local.delete('mundoria-booking-draft-v2');local.delete('mundoria-booking-step-v5');},
  readDraftResumeToken:()=>null,setDraftResumeToken:noop,setPreparedResume:noop,writeDraftResumeToken:noop,setAuthMode:noop,setAuthVerifyPending:noop,setAuthError:noop,
  window:{location:{href:'https://qa.invalid/booking/new'+entry,pathname:'/booking/new',search:entry},history:{state:null,replaceState:noop},localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)}},
  setDraft:value=>{state.draft=typeof value==='function'?value(state.draft):value;},setStepIndex:value=>{state.step=value;},setHydrated:value=>{state.hydrated=value;}};
 vm.runInNewContext(ts.transpileModule('const run='+effect+';run();',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,scope);
 const steps=flow.getFlowSteps(state.draft,{entryLock:scope.entryLock,includeCleanerChoice:false,signedIn:true});
 const d=state.draft;
 return {step:steps[state.step],duration:d.estimatedDurationHours,bedrooms:d.numBedrooms,date:d.scheduledDate,pattern:d.recurrencePattern,service:d.serviceType,pass:state.hydrated===true&&steps[state.step]==='checkout'&&d.guestAddress?.postcode===saved.guestAddress.postcode&&d.estimatedDurationHours===3&&d.numBedrooms===2&&d.scheduledDate==='2027-01-15'&&d.scheduledTime==='10:00'&&d.recurrencePattern==='weekly'&&d.serviceType==='regular'};
});
}
await check('HANDOVER-14','Prepared draft contains another customer saved address','Server page does not expose that address',async()=>{const c=preparedContext();c.state.address.customer_id=other;const rendered=await c.load('app/booking/new/page.tsx').default({searchParams:{draft:sameDay.resumeToken,step:'auth'}});return {addressCount:rendered.props.initialAddresses.length,pass:rendered.props.initialAddresses.length===0};});
await check('HANDOVER-15','Concurrent confirmation loses the unique SetupIntent insert race','Return the booking that won; no retry duplicate',async()=>{const c=preparedContext();c.state.concurrentInsert=true;const r=await book(c,sameDay);return {...r,bookings:c.state.bookings.length,pass:r.status===200&&r.body.reused===true&&c.state.bookings.length===1};});
await check('HANDOVER-16','Unavailable continuation token','Explain unavailable link without starting a different booking',async()=>{const c=setup({draft:null});const page=await c.load('app/booking/new/page.tsx').default({searchParams:{draft:'synthetic-unavailable-token',step:'auth'}});return {message:page.props.children,pass:typeof page.props.children==='string'&&page.props.children.includes('no longer available')};});

await check('REBOOK-01', 'Open a repeat-cleaner link while signed out', 'Normal sign-in keeps the original booking and cleaner preference', async () => {
  const context = setup();
  const page = context.load('app/booking/new/page.tsx');
  let target;
  try {
    await page.default({ searchParams: { rebook: B, keep: '1', fresh: '1' } });
  } catch (error) {
    target = new URL(error.message.replace('REDIRECT ', ''), 'https://qa.invalid');
  }
  return {
    path: target?.pathname,
    pass: target?.pathname === '/login' &&
      target.searchParams.get('redirectTo') === '/booking/new?rebook=' + B + '&keep=1&fresh=1',
  };
});

await check('REBOOK-07', 'Return from sign-in under the correct or a different account', 'Only the owner can preselect the cleaner from the previous visit', async () => {
  const context = setup();
  const visit = { id: B, customer_id: U, cleaner_id: other, address_id: A, service_type: 'regular', status: 'completed', scheduled_date: '2026-12-01', cleaning_standard: 'essential' };
  const tables = { bookings: [visit], addresses: [context.state.address], profiles: [context.state.profile], cleaner_public_profiles: [{ id: other, full_name: 'Maya Example' }] };
  let accountId = U;
  context.stubs['@/lib/supabase/server'] = { createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: accountId } } }) },
    from(table) {
      let rows = tables[table] ?? [];
      const query = {
        select: () => query,
        eq(column, value) { rows = rows.filter((row) => row[column] === value); return query; },
        in(column, values) { rows = rows.filter((row) => values.includes(row[column])); return query; },
        is: () => query, not: () => query, order: () => query, limit: () => query,
        single: async () => ({ data: rows[0] ?? null }),
        maybeSingle: async () => ({ data: rows[0] ?? null }),
        then: (resolve) => resolve({ data: rows }),
      };
      return query;
    },
  }) };
  const page = context.load('app/booking/new/page.tsx');
  const searchParams = { rebook: B, keep: '1', fresh: '1' };
  const own = await page.default({ searchParams });
  accountId = other;
  const forwarded = await page.default({ searchParams });
  return {
    preferred: own.props.initialDraft.preferredCleanerId,
    pass: own.props.fresh && own.props.initialDraft.rebookCleanerChoice === 'same' &&
      own.props.initialDraft.preferredCleanerId === other &&
      !forwarded.props.initialDraft && JSON.stringify(forwarded.props).includes('repeat-booking link is unavailable'),
  };
});

function rebookPilotContext(options = {}) {
  const recipient = {
    booking_id: B, customer_id: U, email: 'synthetic-rebook@mundoria.co.uk',
    customer_first_name: 'Alex', cleaner_first_name: 'Maya',
  };
  const env = {
    VERCEL_ENV: 'production', REBOOK_PILOT_ENABLED: 'true',
    ZOHO_CAMPAIGNS_CLIENT_ID: 'synthetic', ZOHO_CAMPAIGNS_CLIENT_SECRET: 'synthetic',
    ZOHO_CAMPAIGNS_REFRESH_TOKEN: 'synthetic', ZOHO_CAMPAIGNS_REGION: 'com',
    ZOHO_REBOOK_PILOT_LIST_KEY: 'synthetic', ZOHO_REBOOK_PILOT_WORKFLOW_KEY: 'synthetic',
    ZOHO_REBOOK_PILOT_TRIGGER_KEY: 'synthetic',
  };
  const context = setup({ env, rebookCandidates: [recipient], rebookAttempts: [], deliveries: [], ...options });
  context.stubs['@/lib/zoho/campaigns'] = { connectRebookCampaign: async () => ({
    activeRecipients: async () => new Set(context.state.zohoPilotSuppressed ? [] : [recipient.email]),
    trigger: async (email) => {
      context.state.deliveries.push(email);
      if (context.state.uncertainRebook) throw new Error('Synthetic provider timeout');
      return 'submitted';
    },
  }) };
  const pilot = context.load('@/lib/outreach/rebook-pilot.ts');
  env.REBOOK_PILOT_APPROVED_BOOKINGS = pilot.rebookPilotApproval(recipient);
  return { pilot, state: context.state };
}

await check('REBOOK-02', 'Retention pilot stays off unless enabled in production', 'No provider calls or claims', async () => {
  const { pilot, state } = rebookPilotContext();
  state.env.VERCEL_ENV = 'preview';
  const preview = await pilot.runRebookPilot();
  state.env.VERCEL_ENV = 'production';
  delete state.env.REBOOK_PILOT_ENABLED;
  const disabled = await pilot.runRebookPilot();
  return { preview, disabled, pass: !preview.enabled && !disabled.enabled && !state.rebookAttempts.length && !state.deliveries.length };
});

await check('REBOOK-03', 'Two cron runs select the same approved recipient', 'One provider handoff and one durable attempt', async () => {
  const { pilot, state } = rebookPilotContext();
  const results = await Promise.all([pilot.runRebookPilot(), pilot.runRebookPilot()]);
  return {
    results, deliveries: state.deliveries.length,
    pass: state.deliveries.length === 1 && state.rebookAttempts.length === 1 && state.rebookAttempts[0].outcome === 'submitted',
  };
});

await check('REBOOK-04', 'Customer books again or opts out after the pilot claims the visit', 'Eligibility is checked again before the provider handoff', async () => {
  const { pilot, state } = rebookPilotContext({ suppressRebookAfterClaim: true });
  const result = await pilot.runRebookPilot();
  return { result, pass: !state.deliveries.length && state.rebookAttempts[0]?.outcome === 'suppressed' };
});

await check('REBOOK-05', 'Zoho removed the recipient from the active list', 'No attempt is made', async () => {
  const { pilot, state } = rebookPilotContext({ zohoPilotSuppressed: true });
  const result = await pilot.runRebookPilot();
  return { result, pass: result.suppressed === 1 && !state.deliveries.length && !state.rebookAttempts.length };
});

await check('REBOOK-06', 'The recorded cleaner changes after approval or Zoho times out', 'Changed personalisation is held and an uncertain handoff is never repeated', async () => {
  const changed = rebookPilotContext();
  changed.state.rebookCandidates[0].cleaner_first_name = 'Sana';
  await changed.pilot.runRebookPilot();
  const uncertain = rebookPilotContext({ uncertainRebook: true });
  await uncertain.pilot.runRebookPilot();
  const retry = await uncertain.pilot.runRebookPilot();
  return {
    retry,
    pass: !changed.state.deliveries.length && !changed.state.rebookAttempts.length &&
      uncertain.state.deliveries.length === 1 && uncertain.state.rebookAttempts[0]?.outcome === 'needs_review',
  };
});

// Execute the real checkout submit/finish functions, including their synchronous
// click guard. These tests do not replace a browser/Stripe test-mode smoke test.
function checkoutHarness(c, { loseFirstResponse = false, paymentBlockedForPromo = false, paymentBlockedForDates = false } = {}) {
  const relative = 'components/customer/booking-wizard.tsx';
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const tree = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const functions = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && ['pay', 'finishBooking'].includes(node.name?.text)) {
      functions.push(node.getText(tree));
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (functions.length !== 2) throw Error('Checkout handlers not found');
  const calls = { setup: 0, confirmation: [], navigations: [], errors: [] };
  const scope = {
    pendingConfirmationRef: { current: null },
    draftResumeTokenRef: { current: sameDay.resumeToken },
    draftResumeToken: sameDay.resumeToken,
    draftRef: { current: sameDay },
    payingRef: { current: false },
    processing: false,
    paymentBlockedForPromo,
    paymentBlockedForDates,
    stripe: {}, elements: null,
    selectedSavedCard: { id: 'pm_qa' }, selectedPaymentMethodId: 'pm_qa',
    amountPence: 4400,
    ensureSavedAddress: async () => c.state.address,
    bookingPayload: () => sameDay,
    setError: error => calls.errors.push(error),
    setProcessing: value => { scope.processing = value; },
    setPaymentPhase: () => {},
    trackClientActivity: () => {}, trackMetaPurchase: () => {}, trackCrmEvent: () => {},
    clearBookingStorage: () => {},
    router: { replace: url => calls.navigations.push(url), refresh: () => {} },
    fetch: async (url, options) => {
      if (url === '/api/bookings/payment-intent') {
        calls.setup++;
        const result = await quote(c, JSON.parse(options.body));
        return new Response(JSON.stringify(result.body), { status: result.status });
      }
      if (url === '/api/bookings') {
        const input = JSON.parse(options.body);
        calls.confirmation.push(input);
        const result = await book(c, input);
        if (loseFirstResponse && calls.confirmation.length === 1) throw Error('Simulated connection loss after commit');
        return new Response(JSON.stringify(result.body), { status: result.status });
      }
      if (url.endsWith('/complete')) return new Response('{}');
      throw Error('Unexpected checkout request: ' + url);
    },
  };
  vm.runInNewContext(ts.transpileModule(functions.join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, scope);
  return { calls, scope, submit: () => scope.pay({ preventDefault() {} }) };
}

await check('HANDOVER-17', 'Double-click the real checkout submit handler', 'One setup, one confirmation and one booking', async () => {
  const c = preparedContext();
  const h = checkoutHarness(c);
  await Promise.all([h.submit(), h.submit()]);
  return { setups: h.calls.setup, confirmations: h.calls.confirmation.length, bookings: c.state.bookings.length, errors: h.calls.errors,
    pass: h.calls.setup === 1 && h.calls.confirmation.length === 1 && c.state.bookings.length === 1 };
});

await check('HANDOVER-18', 'Lose the success response then click Check booking', 'Reuse the confirmed attempt and return the same booking', async () => {
  const c = preparedContext();
  const h = checkoutHarness(c, { loseFirstResponse: true });
  await h.submit();
  const retained = Boolean(h.scope.pendingConfirmationRef.current);
  await h.submit();
  return { retained, setups: h.calls.setup, confirmations: h.calls.confirmation.length,
    bookings: c.state.bookings.length, navigations: h.calls.navigations,
    pass: retained && h.calls.setup === 1 && h.calls.confirmation.length === 2 &&
      JSON.stringify(h.calls.confirmation[0]) === JSON.stringify(h.calls.confirmation[1]) &&
      c.state.bookings.length === 1 && h.calls.navigations.length === 1 };
});

await check('HANDOVER-19', 'Server creates booking before the browser completes its draft', 'Draft points to booking even if the response is lost', async () => {
  const c = preparedContext();
  const r = await book(c, sameDay);
  return { status: r.status, closed: Boolean(c.state.draft.completed_at), booking: c.state.draft.completed_booking_id,
    pass: r.status === 200 && Boolean(c.state.draft.completed_at) && c.state.draft.completed_booking_id === r.body.bookingId };
});

await check('HANDOVER-20', 'Complete a draft using another customer booking', 'No draft is changed', async () => {
  const c = preparedContext();
  c.state.bookings.push({ id: B, customer_id: other });
  delete c.stubs['@/lib/bookings/drafts'];
  let error;
  try { await c.load('lib/bookings/drafts.ts').completeBookingDraft({ bookingId: B, resumeToken: sameDay.resumeToken, userId: U }); }
  catch (e) { error = e.message; }
  return { error, writes: c.state.writes.length, pass: Boolean(error) && c.state.writes.length === 0 };
});

await check('HANDOVER-21', 'Complete an owned booking with a different customer draft token', 'Update remains scoped to the authenticated customer', async () => {
  const c = preparedContext({ user_id: other });
  c.state.bookings.push({ id: B, customer_id: U });
  delete c.stubs['@/lib/bookings/drafts'];
  await c.load('lib/bookings/drafts.ts').completeBookingDraft({ bookingId: B, resumeToken: sameDay.resumeToken, userId: U });
  const writes = c.state.writes.filter(q => q.table === 'booking_drafts');
  return { updates: writes.length, pass: writes.length > 0 && writes.every(q => q.filters.some(([op, key, value]) => op === 'eq' && key === 'user_id' && value === U)) };
});

await check('HANDOVER-22', 'Admin-prepared guest draft reaches checkout before the background claim', 'Matching customer can confirm the approved same-day booking', async () => {
  const c = preparedContext({ user_id: null, email: 'qa@seed.mundoria.local' });
  const q = await quote(c, sameDay);
  const r = await book(c, sameDay);
  return { quoteStatus: q.status, bookingStatus: r.status, owner: c.state.draft.user_id,
    pass: q.status === 200 && r.status === 200 && c.state.draft.user_id === U };
});

await check('HANDOVER-23', 'Another email tries to claim a guest draft during card setup', 'No automatic handover or short-notice approval', async () => {
  const c = preparedContext({ user_id: null, email: 'another@seed.mundoria.local' });
  const q = await quote(c, sameDay);
  return { status: q.status, owner: c.state.draft.user_id,
    pass: q.status === 400 && c.state.draft.user_id === null };
});

await check('BOOKING-TEST-01', 'An admin marks and unmarks a paid booking as a test', 'Only the audit label changes and repeating a request leaves one mark', async () => {
  const c = setup({ bookings: [{ id: B, customer_id: other, payment_status: 'released', amount_total: 44 }] });
  c.state.profile.role = 'admin';
  c.stubs['next/cache'] = { revalidatePath: () => {} };
  const { POST } = c.load('app/api/admin/bookings/[id]/test-label/route.ts');
  const mark = markedAsTest => POST(new Request('https://qa.invalid/test-label', {
    method: 'POST', body: JSON.stringify({ markedAsTest }),
  }), { params: { id: B } });
  const statuses = [(await mark(true)).status, (await mark(true)).status, (await mark(false)).status];
  const actions = c.state.writes.map(row => [row.table, row.value.action]);
  return { statuses, actions, pass: statuses.every(status => status === 200) &&
    JSON.stringify(actions) === JSON.stringify([
      ['admin_action_logs', 'booking_test_marked'],
      ['admin_action_logs', 'booking_test_removed'],
    ]) &&
    c.state.bookings[0].payment_status === 'released' && c.state.bookings[0].amount_total === 44 };
});

await check('BOOKING-TEST-02', 'Non-admins and admins with incomplete MFA cannot mark a test booking', 'Return 403 and write no label', async () => {
  const c = setup({ bookings: [{ id: B, customer_id: other }] });
  c.stubs['next/cache'] = { revalidatePath: () => {} };
  const { POST } = c.load('app/api/admin/bookings/[id]/test-label/route.ts');
  const mark = () => POST(new Request('https://qa.invalid/test-label', {
    method: 'POST', body: JSON.stringify({ markedAsTest: true }),
  }), { params: { id: B } });
  const customerStatus = (await mark()).status;
  c.state.profile.role = 'admin';
  c.state.aal = 'aal1';
  const mfaStatus = (await mark()).status;
  return { customerStatus, mfaStatus, pass: customerStatus === 403 && mfaStatus === 403 && !c.state.writes.length };
});

// Three booked hours: the free hour lands on the first visit. Two hours or
// less moves it to the second visit (Option B, 18 Dec 2026), see MUN1H-09.
const freeHourDraft = { ...payload, promoCode: ' mun1h ', serviceType: 'regular', isRecurring: true, recurrencePattern: 'weekly', estimatedDurationHours: 3 };

await check('MUN1H-01', 'Apply MUN1H and book without a callback request', 'Save three hours of visit time with two hours billed and retain idempotent confirmation', async () => {
  const c = setup();
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  const validate = await c.load('app/api/promos/validate/route.ts').POST(new Request('https://qa.invalid/api/promos/validate', {
    method: 'POST',
    body: JSON.stringify({ ...freeHourDraft, code: freeHourDraft.promoCode, addressId: null }),
  }));
  const promo = await validate.json();
  const payment = await quote(c, freeHourDraft);
  const confirmation = await book(c, freeHourDraft);
  const retry = await book(c, freeHourDraft);
  const saved = c.state.bookings[0];
  return { validation: validate.status, payment: payment.status, booking: confirmation.status, retry: retry.status,
    pass: validate.ok && promo.freeHours === 1 && payment.status === 200 && confirmation.status === 200 &&
      retry.body.reused === true && c.state.bookings.length === 1 &&
      c.state.metadata.billed_hours === '3' && saved?.estimated_duration_hours === 4 &&
      saved.offer_free_hours === 1 && saved.offer_kind === 'free_hour_code' &&
      saved.amount_total === payment.body.amount && saved.setup_fee_pence === 1500 };
});

// Custom visit dates are for admin-prepared bookings: the customer completes
// a draft an admin prepared for them.
const CUSTOM_DATES_TOKEN = 'custom-dates-resume-token-123456';
function asPrepared(c, draft) {
  c.state.draft = { id: 'draft_custom', user_id: U, prepared_by: other, completed_at: null,
    resume_token: CUSTOM_DATES_TOKEN, draft };
  return { ...draft, resumeToken: CUSTOM_DATES_TOKEN };
}

await check('RECURRING-DATES-06', 'A customer books custom dates without an admin-prepared booking',
  'Refuse the quote and the booking with the admin-only message', async () => {
  const c = setup();
  const draft = { ...freeHourDraft, promoCode: '', recurrencePattern: 'custom', customRecurrenceDates: ['2027-01-29'] };
  const quoted = await quote(c, draft);
  const booked = await book(c, draft);
  return { quoted: quoted.status, booked: booked.status, error: quoted.body?.error,
    pass: quoted.status === 400 && booked.status === 400 && /arranged by the Mundoria team/.test(quoted.body?.error ?? '') &&
      c.state.bookings.length === 0 };
});

await check('RECURRING-DATES-01', 'Book regular cleaning on two hand-picked dates with MUN1H',
  'Save the first visit and exactly the two chosen visits, with no automatic future dates', async () => {
  const c = setup({testRecurringCalendar:true});
  delete c.stubs['@/lib/bookings/recurring'];
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  const draft = asPrepared(c, { ...freeHourDraft, recurrencePattern: 'custom', customRecurrenceDates: ['2027-02-01','2027-01-23'] });
  const estimate = await c.load('app/api/bookings/payment-intent/route.ts').POST(
    new Request('https://qa.invalid/api/bookings/payment-intent?quote=1', {
      method: 'POST', body: JSON.stringify(draft),
    }),
  );
  const estimateBody = await estimate.json();
  const payment = await quote(c, draft);
  const created = await book(c, draft);
  const reused = await book(c, draft);
  const [root, second, third] = c.state.bookings;
  if (!root || !second || !third) return { payment: payment.status, created: created.status, body: created.body, pass: false };
  const scheduler = c.load('lib/bookings/recurring.ts');
  const admin = c.stubs['@/lib/supabase/admin'].createAdminClient();
  c.state.now = '2027-02-02T12:00:00Z';
  const rolled = await scheduler.ensureFollowOnForParent(admin, root.id);
  const dates = c.state.bookings.map(row => row.scheduled_date);
  return {
    payment: payment.status, created: created.status, dates,
    pass: payment.status === 200 && created.status === 200 && reused.body.reused === true &&
      root.estimated_duration_hours === 4 && root.offer_free_hours === 1 && root.recurrence_pattern === 'custom' &&
      second.estimated_duration_hours === 3 && third.estimated_duration_hours === 3 &&
      estimate.ok && estimateBody.amount === root.amount_total && estimateBody.followingAmount === second.amount_total &&
      estimateBody.offerFreeHours === 1 && estimateBody.firstVisitHours === 4 &&
      !rolled && JSON.stringify(dates) === JSON.stringify(['2027-01-15','2027-01-23','2027-02-01']),
  };
});

// Regular cleans: one cancelled visit is a skip, ending is explicit (23 Dec 2026).
async function weeklyPlan() {
  const c = setup({ testRecurringCalendar: true });
  delete c.stubs['@/lib/bookings/recurring'];
  const draft = { ...freeHourDraft, promoCode: '', estimatedDurationHours: 3 };
  await quote(c, draft);
  await book(c, draft);
  const scheduler = c.load('lib/bookings/recurring.ts');
  const admin = c.stubs['@/lib/supabase/admin'].createAdminClient();
  return { c, scheduler, admin, root: c.state.bookings[0] };
}

await check('SERIES-CANCEL-01', 'A customer cancels one visit of a regular clean',
  'The cancelled date is never booked again and the plan carries on with the next visit', async () => {
  const { c, scheduler, admin, root } = await weeklyPlan();
  const next = c.state.bookings[1];
  next.status = 'cancelled';
  next.cancellation_reason = 'Away that week';
  await scheduler.ensureFollowOnForParent(admin, root.id);
  const dates = c.state.bookings.map(row => [row.scheduled_date, row.status]);
  return { dates, pass: c.state.bookings.length === 3 &&
    c.state.bookings.filter(row => row.scheduled_date === next.scheduled_date).length === 1 &&
    c.state.bookings[2].scheduled_date > next.scheduled_date && c.state.bookings[2].status === 'pending_match' };
});

await check('SERIES-CANCEL-02', 'A customer cancels only the first visit of a regular clean',
  'That is a skip: the plan keeps booking visits', async () => {
  const { c, scheduler, admin, root } = await weeklyPlan();
  root.status = 'cancelled';
  root.cancellation_reason = 'Away that day';
  root.cancellation_type = 'customer_request';
  c.state.bookings[1].status = 'cancelled';
  const nightly = await scheduler.ensureUpcomingRecurringFollowOns(admin);
  const failedCard = { ...root, cancellation_type: 'payment_failure' };
  return { nightly, count: c.state.bookings.length,
    pass: nightly.created === 1 && c.state.bookings.length === 3 &&
      scheduler.planStillRunning(root) && !scheduler.planStillRunning(failedCard) &&
      !scheduler.planStillRunning({ ...root, status: 'completed', series_ended_at: '2026-12-23T10:00:00Z' }) };
});

await check('SERIES-CANCEL-03', 'A customer ends their regular clean from a later visit after the first was completed',
  'Every upcoming visit is cancelled, the plan is marked ended and nothing new is booked', async () => {
  const { c, scheduler, admin, root } = await weeklyPlan();
  root.status = 'completed';
  root.customer_id = U;
  c.state.bookings[1].customer_id = U;
  delete c.stubs['@/lib/bookings/series-actions'];
  c.stubs['@/lib/bookings/setup-fee'] = { resetAddressSetup: async () => {} };
  c.stubs['@/lib/bookings/cancel-booking'] = {
    cancellationWriteFields: ({ type }) => ({ status: 'cancelled', cancellation_type: type }),
    freeCancellationSnapshot: () => ({}),
  };
  const actions = c.load('lib/bookings/series-actions.ts');
  const result = await actions.cancelSeriesVisits({ bookingId: c.state.bookings[1].id, customerId: U, reason: 'Moving away' });
  const created = await scheduler.ensureFollowOnForParent(admin, root.id);
  return { result, ended: root.series_ended_at, created, statuses: c.state.bookings.map(row => row.status),
    pass: result.cancelled === 1 && Boolean(root.series_ended_at) && created === false &&
      c.state.bookings.length === 2 && c.state.bookings[1].status === 'cancelled' && root.status === 'completed' };
});

await check('RECURRING-DATES-02', 'Try missing, duplicate, or changed custom visit dates',
  'Require a later date and reject changes to the schedule after the card was confirmed', async () => {
  const c = setup();
  const draft = asPrepared(c, { ...freeHourDraft, promoCode:'', recurrencePattern:'custom', customRecurrenceDates: ['2027-01-23'] });
  const missing = await quote(c, { ...draft, customRecurrenceDates: [] });
  const invalid = await quote(c, { ...draft, customRecurrenceDates: ['2027-01-29', '2027-01-29'] });
  const oneOff = await quote(c, { ...draft, isRecurring: false });
  const payment = await quote(c, draft);
  const changed = await book(c, { ...draft, customRecurrenceDates: ['2027-01-24'] });
  return { missing: missing.status, invalid: invalid.status, oneOff: oneOff.status, payment: payment.status, changed: changed.status,
    pass: missing.status === 400 && invalid.status === 400 && oneOff.status === 400 && payment.status === 200 &&
      changed.status === 400 && c.state.bookings.length === 0 };
});

await check('RECURRING-DATES-05', 'Select exactly one custom follow-on date',
  'Book only the first visit and the hand-picked later date', async () => {
  const c = setup({testRecurringCalendar:true});
  delete c.stubs['@/lib/bookings/recurring'];
  const draft = asPrepared(c, { ...freeHourDraft, promoCode: '', recurrencePattern:'custom', customRecurrenceDates: ['2027-01-29'] });
  const quoted = await quote(c, draft);
  const booked = await book(c, draft);
  const dates = c.state.bookings.map(row => row.scheduled_date);
  return {
    quoted: quoted.status, booked: booked.status, dates,
    pass: quoted.status === 200 && booked.status === 200 &&
      JSON.stringify(dates) === JSON.stringify(['2027-01-15', '2027-01-29']),
  };
});

await check('RECURRING-DATES-03', 'An admin prepares a same-day MUN1H booking with a different second visit date',
  'Validate admin input, load the dates from the handover link, and confirm the correct schedule under the customer account', async () => {
  const c = setup({testAssistedDates:true,testRecurringCalendar:true});
  delete c.stubs['@/lib/bookings/recurring'];
  delete c.stubs['@/lib/bookings/drafts'];
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  c.stubs['@/lib/geo/geocode'] = { geocodeAddress: async () => null };
  c.stubs['@/lib/admin/auth'] = {
    requireAdmin: async () => ({ admin: c.stubs['@/lib/supabase/admin'].createAdminClient(), user: { id: other } }),
    logAdminAction: async () => {},
  };
  const body = {
    email: c.state.profile.email, firstName: 'QA', lastName: 'Customer', phone: '07700900000',
    booking: {
      house: '23', street: 'Colmore Row', city: 'Birmingham', postcode: 'B3 2BS',
      propertyType: 'house', bedrooms: 1, bathrooms: 1, hasPets: false,
      serviceType: 'regular', cleaningStandard: 'essential', durationHours: 3, frequency: 'custom',
      scheduledDate: '2026-12-08', scheduledTime: '16:00', promoCode: 'MUN1H',
      customRecurrenceDates: ['2026-12-16'],
    },
  };
  const adminRoute = c.load('app/api/admin/customers/route.ts');
  const prepare = (booking) => adminRoute.POST(new Request('https://qa.invalid/api/admin/customers', {
    method: 'POST', body: JSON.stringify({ ...body, booking }),
  }));
  const invalid = await prepare({ ...body.booking, customRecurrenceDates: ['2026-12-22', '2026-12-22'] });
  const writesBeforePrepare = c.state.writes.length;
  const prepared = await prepare(body.booking);
  const result = await prepared.json();
  if (!prepared.ok || !result.bookingLink) return { status: prepared.status, result, pass: false };
  const token = new URL(result.bookingLink).searchParams.get('draft');
  const handover = await c.load('app/api/booking-drafts/[token]/route.ts').GET(
    new Request('https://qa.invalid/api/booking-drafts/' + token), { params: { token } },
  );
  const resume = await handover.json();
  const draft = { ...resume.draft, resumeToken: token };
  const payment = await quote(c, draft);
  const confirmed = await book(c, draft);
  const [first, second] = c.state.bookings;
  c.state.bookings.forEach(row => { row.status = 'cancelled'; });
  const repeated = await prepare(body.booking);
  return { invalid:invalid.status, prepared:prepared.status, checkout:payment.status, confirmed:confirmed.status,
    repeated:repeated.status, dates:c.state.bookings.map(row=>row.scheduled_date),
    pass: invalid.status===400 && writesBeforePrepare===0 &&
      handover.ok && resume.preparedByAdmin && resume.draft.customRecurrenceDates[0]==='2026-12-16' &&
      payment.status===200 && confirmed.status===200 && first?.offer_free_hours===1 &&
      first?.scheduled_date==='2026-12-08' && second?.scheduled_date==='2026-12-16' &&
      second?.estimated_duration_hours===3 && c.state.sentEmails[0]?.data.bookingUrl===result.bookingLink &&
      repeated.status===400 && c.state.sentEmails.length===1 };
});

await check('RECURRING-DATES-04', 'Try to pay without choosing a later custom visit',
  'Wait for valid dates before saving a card', async () => {
  const c = setup();
  const h = checkoutHarness(c, { paymentBlockedForDates: true });
  await h.submit();
  return { setups: h.calls.setup, pass: h.calls.setup === 0 && c.state.bookings.length === 0 };
});

await check('MUN1H-09', 'Apply MUN1H to a two-hour regular clean',
  'Option B: the first visit stays at two hours and the free hour goes on the second visit, once', async () => {
  const c = setup({ testRecurringCalendar: true });
  delete c.stubs['@/lib/bookings/recurring'];
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  const draft = { ...freeHourDraft, estimatedDurationHours: 2 };
  const validate = await c.load('app/api/promos/validate/route.ts').POST(new Request('https://qa.invalid/api/promos/validate', {
    method: 'POST',
    body: JSON.stringify({ ...draft, code: draft.promoCode, addressId: null }),
  }));
  const promo = await validate.json();
  const payment = await quote(c, draft);
  const created = await book(c, draft);
  const [first, second] = c.state.bookings;
  return { validation: validate.status, message: promo.message, payment: payment.status, created: created.status,
    first: first && { hours: first.estimated_duration_hours, free: first.offer_free_hours, setup: first.setup_fee_pence, offer: first.deferred_offer },
    second: second && { hours: second.estimated_duration_hours, free: second.offer_free_hours, kind: second.offer_kind },
    pass: validate.ok && promo.freeHours === 1 && /second clean/.test(promo.message ?? '') &&
      payment.status === 200 && created.status === 200 &&
      first?.estimated_duration_hours === 2 && !first.offer_free_hours && first.setup_fee_pence === 750 &&
      first.amount_total === payment.body.amount &&
      second?.estimated_duration_hours === 3 && second.offer_free_hours === 1 && second.offer_kind === 'free_hour_code' &&
      first.deferred_offer?.freeHours === 1 && first.deferred_offer?.appliedToBookingId === second.id };
});

await check('MUN1H-02', 'Attempt MUN1H on an ineligible visit or with a prior booking', 'Reject before setup and after a stale quote', async () => {
  const c = setup();
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  const oneOff = await quote(c, { ...freeHourDraft, isRecurring: false, recurrencePattern: null });
  const tooShort = await quote(c, { ...freeHourDraft, estimatedDurationHours: 1 });
  const valid = await quote(c, freeHourDraft);
  c.state.bookings.push({ id: other, customer_id: U, status: 'completed' });
  const stale = await book(c, freeHourDraft);
  const used = await quote(c, freeHourDraft);
  return { oneOff: oneOff.status, tooShort: tooShort.status, valid: valid.status, stale: stale.status, used: used.status,
    pass: oneOff.status === 400 && tooShort.status === 400 && valid.status === 200 &&
      stale.status === 400 && used.status === 400 && c.state.bookings.length === 1 };
});

await check('MUN1H-03', 'Click to book before applying MUN1H', 'Wait for the customer to apply or remove the code before starting card setup', async () => {
  const c = setup();
  const h = checkoutHarness(c, { paymentBlockedForPromo: true });
  await h.submit();
  return { setups: h.calls.setup, bookings: c.state.bookings.length, pass: h.calls.setup === 0 && c.state.bookings.length === 0 };
});

await check('MUN1H-04', 'A concurrent request redeems the code after eligibility was checked', 'The database winner keeps the offer and the second confirmation gets a clear recovery message', async () => {
  const c = setup({ freeHourConcurrentRedemption: true });
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  const quoted = await quote(c, freeHourDraft);
  const booking = await book(c, freeHourDraft);
  return { quote: quoted.status, booking: booking.status, pass: quoted.status === 200 &&
    booking.status === 409 && /Remove the code/.test(booking.body.error) && c.state.bookings.length === 0 };
});

await check('MUN1H-08', 'Reuse MUN1H after the first booking is cancelled',
  'Reject reuse during promotion validation and checkout while allowing a retry of the original confirmation', async () => {
  const c = setup();
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  const payment = await quote(c, freeHourDraft);
  const confirmed = await book(c, freeHourDraft);
  if (confirmed.status !== 200) return { payment: payment.status, confirmed: confirmed.status, pass: false };
  c.state.bookings[0].status = 'cancelled';
  const validate = await c.load('app/api/promos/validate/route.ts').POST(new Request('https://qa.invalid/api/promos/validate', {
    method: 'POST',
    body: JSON.stringify({ ...freeHourDraft, code: freeHourDraft.promoCode, addressId: null }),
  }));
  const reuse = await quote(c, freeHourDraft);
  const retry = await book(c, freeHourDraft);
  return { validation: validate.status, reuse: reuse.status, retry: retry.status,
    pass: payment.status === 200 && validate.status === 400 && reuse.status === 400 &&
      /once per customer/.test(reuse.body.error) && retry.body.reused === true && c.state.bookings.length === 1 };
});

await check('MUN1H-05', 'Try the superseded promo code', 'Reject it before setting up payment', async () => {
  const c = setup();
  const payment = await quote(c, { ...freeHourDraft, promoCode: 'FREEHOUR' });
  return { status: payment.status, pass: payment.status === 400 &&
    payment.body.error === 'That promo code is invalid or has expired.' && c.state.bookings.length === 0 };
});

await check('MUN1H-06', 'Review a MUN1H price on a preview deployment', 'Preview the discount without creating a Stripe setup or a live booking', async () => {
  const c = setup({ env: { VERCEL_ENV: 'preview' } });
  delete c.stubs['@/lib/bookings/redeem-first-visit-offer'];
  const { POST } = c.load('app/api/bookings/payment-intent/route.ts');
  const previewPrice = await POST(new Request('https://qa.invalid/api/bookings/payment-intent?quote=1', {
    method: 'POST', body: JSON.stringify(freeHourDraft),
  }));
  const price = await previewPrice.json();
  const payment = await quote(c, freeHourDraft);
  return { quote: previewPrice.status, payment: payment.status, pass: previewPrice.ok &&
    price.promoApplied === true && price.billableHours === 3 &&
    payment.status === 409 && c.state.metadata.offer_kind === undefined && c.state.bookings.length === 0 };
});
await check('MUN1H-07', 'Submit an offer claim or an explicit callback request', 'Offer claims save the lead without starting callback outreach', async () => {
  const c = setup();
  const claims = [];
  const events = [];
  const callbacks = [];
  const alerts = [];
  c.stubs['@/lib/outreach/leads'] = {
    upsertLead: async input => {
      claims.push(input);
      return { lead: { id: B } };
    },
    logLeadEvent: async (...args) => { events.push(args); },
  };
  c.stubs['@/lib/outreach/engine'] = { captureCallbackLead: async input => { callbacks.push(input); } };
  c.stubs['@/lib/outreach/config'] = { outreachEnabled: () => false };
  c.stubs['@/lib/admin/notify-callback-desk'] = { notifyCallbackDeskChange: async input => { alerts.push(input); } };
  const { POST } = c.load('app/api/callback-leads/route.ts');
  const submit = input => POST(new Request('https://qa.invalid/api/callback-leads', {
    method: 'POST',
    body: JSON.stringify({ fullName: 'Test Lead', email: 'promo@example.test', phone: '7700900123', ...input }),
  }));

  const claim = await submit({ intent: 'free_hour_offer', source: 'meta_offer', attribution: { utm_source: 'test' } });
  const invalid = await submit({ intent: 'free_hour_offer', fullName: ' ' });
  const claimDidNotRequestCallback = !c.state.writes.length && !callbacks.length && !alerts.length;
  const callback = await submit({ availableIn10Min: true, source: 'meta_offer' });
  const callbackWrites = c.state.writes.filter(row => row.table === 'callback_leads');
  return {
    claim: claim.status,
    invalid: invalid.status,
    callback: callback.status,
    pass: claim.ok && invalid.status === 400 && claimDidNotRequestCallback && callback.ok &&
      claims.length === 1 && claims[0].source === 'book-2-get-1-free' && claims[0].lastName === 'Lead' &&
      events.length === 1 && events[0][1] === 'offer.free_hour_claimed' && events[0][3].attribution.utm_source === 'test' &&
      callbacks.length === 1 && alerts.length === 1 && callbackWrites.length === 1 &&
      callbackWrites[0].value.available_in_10_min === true,
  };
});
for(const row of rows) console.log(JSON.stringify(row));
console.log(JSON.stringify({total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length}));
process.exitCode=rows.some(r=>!r.pass)?1:0;
})();
