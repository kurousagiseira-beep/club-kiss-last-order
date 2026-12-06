import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,updateDoc,getDoc,deleteDoc,serverTimestamp} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
const env=await initializeTestEnvironment({projectId:'demo-kiss-billing',firestore:{rules:readFileSync('tests/firestore.billing.rules','utf8')}});
try {
 const ref=(ctx)=>doc(ctx.firestore(),'club_kiss_billing','2026-12-06_2');
 const staff=ref(env.authenticatedContext('staff',{email:'kurousagiseira+staff@gmail.com'}));
 const admin=ref(env.authenticatedContext('admin',{email:'kurousagiseira@gmail.com'}));
 const other=ref(env.authenticatedContext('other',{email:'other@example.com'}));
 const guest=ref(env.unauthenticatedContext());
 const data={day:'2026-12-06',table:'2',staff:'test',plan:'normal',guests:1,nominations:0,unitPrices:{},revision:1,visitId:'12345678-1234-1234-1234-123456789abc',state:'open',updatedAt:serverTimestamp()};
 await assertFails(setDoc(other,data));
 await assertSucceeds(setDoc(staff,data));
 await assertSucceeds(getDoc(admin));
 await assertSucceeds(getDoc(staff));
 await assertFails(getDoc(other));
 await assertFails(getDoc(guest));
 await assertFails(updateDoc(staff,{state:'closed',revision:2,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(staff,{guests:2,revision:1,updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(staff,{guests:2,revision:2,updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(admin,{state:'closed',revision:3,updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(staff,{guests:3,revision:4,updatedAt:serverTimestamp()}));
 await assertFails(deleteDoc(admin));
 console.log('12 authorization assertions passed');
} finally {await env.cleanup()}
