import 'dotenv/config';
import {Bot, Keyboard} from 'grammy';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction} from '@solana/web3.js';
import {createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID} from '@solana/spl-token';

function required(name:string):string {const value=process.env[name];if(!value) throw new Error(`Missing ${name}`);return value;}
const bot=new Bot(required('TELEGRAM_BOT_TOKEN'));
function loadPayer():Keypair {
 const json=process.env.FEE_PAYER_KEYPAIR_JSON || readFileSync(required('FEE_PAYER_KEYPAIR_PATH'),'utf8');
 try {return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(json)));}
 catch {throw new Error('Invalid bot fee payer keypair JSON.');}
}
const payer=loadPayer();
const program=new PublicKey(required('ESCROW_PROGRAM_ID'));
const mint=new PublicKey(process.env.USDC_MINT || '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
if(mint.toBase58()!=='4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU') throw Error('Only the Devnet USDC mint is supported.');
const rpc=new Connection(process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com','confirmed');
const db=new DatabaseSync(process.env.RATE_LIMIT_DB_PATH || './soldrop-rate-limit.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS failed_attempts (user_id TEXT NOT NULL, attempted_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS attempts_user_time ON failed_attempts(user_id, attempted_at);');
const alphabet=/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789#@$&!]{8}$/;
const hash=(value:string)=>createHash('sha256').update(value).digest();
const disc=(name:string)=>hash(`global:${name}`).subarray(0,8);
type Drop={hash:Buffer;address:PublicKey;sender:PublicKey;amount:bigint};
type Session={drop:Drop;step:'currency'|'bank'|'account'|'confirm';currency?:string;rate?:number;rateDate?:string;bank?:string;accountLast4?:string};
const sessions=new Map<number,Session>();
const running=new Set<number>();
const currencies=['NGN','GBP','USD','KES'];
function failures(id:number) {const now=Date.now();db.prepare('DELETE FROM failed_attempts WHERE attempted_at < ?').run(now-3600000);return Number((db.prepare('SELECT count(*) AS n FROM failed_attempts WHERE user_id = ? AND attempted_at >= ?').get(String(id),now-3600000) as {n:number}).n);}
function fail(id:number){db.prepare('INSERT INTO failed_attempts VALUES (?, ?)').run(String(id),Date.now());}
async function findDrop(code:string):Promise<Drop|null>{
 const digest=hash(code);const [address]=PublicKey.findProgramAddressSync([Buffer.from('drop'),digest],program);const info=await rpc.getAccountInfo(address,'confirmed');
 if(!info || !info.owner.equals(program) || info.data.length!==81 || !info.data.subarray(0,8).equals(hash('account:DropAccount').subarray(0,8)))return null;
 const sender=new PublicKey(info.data.subarray(8,40));const authority=new PublicKey(info.data.subarray(40,72));if(!authority.equals(payer.publicKey))return null;
 const amount=info.data.readBigUInt64LE(72);if(amount===0n || amount > BigInt(Number.MAX_SAFE_INTEGER))return null;
 return {hash:digest,address,sender,amount};
}
async function rate(currency:string):Promise<{rate:number;date:string}>{
 if(currency==='USD')return {rate:1,date:new Date().toISOString().slice(0,10)};
 for(const url of ['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json','https://latest.currency-api.pages.dev/v1/currencies/usd.json']){
  try{const response=await fetch(url,{signal:AbortSignal.timeout(8000)});if(!response.ok)continue;const data=await response.json() as {date:string;usd:Record<string,number>};const n=data.usd[currency.toLowerCase()];if(Number.isFinite(n)&&n>0)return {rate:n,date:data.date};}catch{/* Try the fallback. */}
 }
 throw Error('Exchange rates are unavailable right now. Please try again.');
}
async function claim(drop:Drop):Promise<string>{
 const vault=getAssociatedTokenAddressSync(mint,drop.address,true);const destination=getAssociatedTokenAddressSync(mint,payer.publicKey);
 const tx=new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(payer.publicKey,destination,payer.publicKey,mint),new TransactionInstruction({programId:program,keys:[{pubkey:payer.publicKey,isSigner:true,isWritable:true},{pubkey:drop.sender,isSigner:false,isWritable:true},{pubkey:mint,isSigner:false,isWritable:false},{pubkey:drop.address,isSigner:false,isWritable:true},{pubkey:vault,isSigner:false,isWritable:true},{pubkey:destination,isSigner:false,isWritable:true},{pubkey:TOKEN_PROGRAM_ID,isSigner:false,isWritable:false}],data:Buffer.concat([disc('claim_drop'),drop.hash])}));
 return sendAndConfirmTransaction(rpc,tx,[payer],{commitment:'confirmed'});
}
bot.command('start',async ctx=>{if(ctx.chat.type!=='private' || !ctx.from)return; sessions.delete(ctx.from.id);await ctx.reply('Welcome to SolDrop ✨\n\nPaste your 8-character claim code to get started. Your payout is a demo: USDC is claimed on Solana Devnet, and the bank receipt is simulated.');});
bot.command('cancel',async ctx=>{if(ctx.chat.type!=='private' || !ctx.from)return;sessions.delete(ctx.from.id);await ctx.reply('Cancelled. Send a code whenever you are ready.',{reply_markup:{remove_keyboard:true}});});
bot.on('message:text',async ctx=>{
 if(ctx.chat.type!=='private')return;const id=ctx.from.id; if(running.has(id))return;running.add(id);
 try {const text=ctx.message.text.trim();const session=sessions.get(id);
  if(!session){
   if(failures(id)>=5){await ctx.reply('Too many failed attempts. Please try again in one hour.');return;}
   const code=text.toUpperCase();if(!alphabet.test(code)){fail(id);await ctx.reply('That code is not valid. Check the 8 characters and try again.');return;}
   const drop=await findDrop(code);if(!drop){fail(id);await ctx.reply('This code is invalid, already claimed, cancelled, or belongs to another bot.');return;}
   sessions.set(id,{drop,step:'currency'});await ctx.reply(`Your drop is ${(Number(drop.amount)/1_000_000).toFixed(2)} USDC.\n\nChoose a currency. The bank payout is simulated.`,{reply_markup:new Keyboard().text('NGN').text('GBP').row().text('USD').text('KES').resized()});return;
  }
  if(session.step==='currency'){
   const currency=text.toUpperCase();if(!currencies.includes(currency)){await ctx.reply('Choose NGN, GBP, USD, or KES.');return;}
   const fx=await rate(currency);session.currency=currency;session.rate=fx.rate;session.rateDate=fx.date;session.step='bank';const converted=Number(session.drop.amount)/1_000_000*fx.rate;
   await ctx.reply(`Estimated payout: ${new Intl.NumberFormat('en',{style:'currency',currency}).format(converted)}\nRate: 1 USD = ${fx.rate} ${currency} (published ${fx.date}).\n\nThis is a simulated bank payout. Enter your bank name.`,{reply_markup:{remove_keyboard:true}});return;
  }
  if(session.step==='bank'){if(text.length<2||text.length>80){await ctx.reply('Enter a bank name between 2 and 80 characters.');return;}session.bank=text;session.step='account';await ctx.reply('Enter a demo account number. Do not use real bank details.');return;}
  if(session.step==='account'){const account=text.replace(/[\s-]/g,'');if(!/^[a-zA-Z0-9]{4,34}$/.test(account)){await ctx.reply('Enter a valid account identifier (4–34 letters or numbers).');return;}session.accountLast4=account.slice(-4);session.step='confirm';try{await ctx.deleteMessage();}catch{/* Deletion depends on Telegram permissions. */}await ctx.reply(`Bank: ${session.bank}\nAccount ending: ${session.accountLast4}\n\nConfirm to claim the USDC into the demo treasury and generate a simulated bank receipt. No bank transfer will occur.`,{reply_markup:new Keyboard().text('Confirm claim').text('Cancel').resized()});return;}
  if(text.toLowerCase()==='cancel'){sessions.delete(id);await ctx.reply('Cancelled.',{reply_markup:{remove_keyboard:true}});return;}
  if(text.toLowerCase()!=='confirm claim'){await ctx.reply('Choose Confirm claim or Cancel.');return;}
  const sig=await claim(session.drop);const total=Number(session.drop.amount)/1_000_000*(session.rate ?? 1);sessions.delete(id);
  await ctx.reply(`SIMULATED BANK RECEIPT\n\nAmount: ${new Intl.NumberFormat('en',{style:'currency',currency:session.currency}).format(total)}\nBank: ${session.bank}\nAccount ending: ${session.accountLast4}\nStatus: Simulated — no bank transfer was made\n\nDevnet USDC claim: https://explorer.solana.com/tx/${sig}?cluster=devnet`,{reply_markup:{remove_keyboard:true}});
 } catch(e){console.error('Bot operation failed:',e instanceof Error?e.message:'unknown error');await ctx.reply('Something went wrong. If you confirmed a claim, check the drop status before retrying. Otherwise, please try again.');} finally {running.delete(id);}
});
bot.catch(err=>console.error('Telegram error:',err.message));
console.log(`SolDrop bot starting. Fee payer / claim authority: ${payer.publicKey.toBase58()}`);
for(const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>{void bot.stop().then(()=>db.close()).catch(()=>{process.exitCode=1;});});
bot.start();
