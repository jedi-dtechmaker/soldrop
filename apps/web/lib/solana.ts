import {Buffer} from 'buffer';
import {Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction} from '@solana/web3.js';
import {ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync} from '@solana/spl-token';

export const rpc = new Connection(process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.devnet.solana.com', 'confirmed');
export const mint = new PublicKey(process.env.NEXT_PUBLIC_USDC_MINT || '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
export async function usdcBalance(owner: PublicKey): Promise<string> {
 const account = getAssociatedTokenAddressSync(mint, owner);
 if (!await rpc.getAccountInfo(account)) return '0.00';
 const {value} = await rpc.getTokenAccountBalance(account);
 return Number(value.uiAmountString ?? '0').toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 6});
}
export async function checkSenderFeePayer(owner: PublicKey): Promise<void> {
 const account = await rpc.getAccountInfo(owner);
 if (!account || account.lamports === 0) throw new Error('This wallet has no Devnet SOL. Copy its address and request test SOL from faucet.solana.com, then try again.');
 if (!account.owner.equals(SystemProgram.programId) || account.executable) throw new Error('This wallet cannot pay Solana transaction fees. Check that the signed-in wallet is a standard Solana account.');
}
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789#@$&!';
export function generateCode(): string { let code = ''; while (code.length < 8) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < Math.floor(256 / alphabet.length) * alphabet.length) code += alphabet[b % alphabet.length]; } return code; }
export async function hashCode(code: string): Promise<Buffer> { return Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code.trim().toUpperCase()))); }
async function discriminator(name: string) { return Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`global:${name}`))).subarray(0,8); }
function config() { const id = process.env.NEXT_PUBLIC_ESCROW_PROGRAM_ID; const authority = process.env.NEXT_PUBLIC_CLAIM_AUTHORITY; if (!id || !authority) throw new Error('Set the escrow program ID and claim authority in your web environment.'); return {program: new PublicKey(id), authority: new PublicKey(authority)}; }
export function amountUnits(input: string): bigint { if (!/^\d+(\.\d{1,6})?$/.test(input)) throw new Error('Enter a positive amount with up to 6 decimal places.'); const [whole, fraction = ''] = input.split('.'); const n = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6,'0')); if (n <= 0n || n > 9007199254740991n) throw new Error('Enter a valid amount.'); return n; }
export async function buildDrop(sender: PublicKey, code: string, amount: bigint, cancel = false): Promise<Transaction> {
 const {program, authority} = config(); const hash = await hashCode(code); const [drop] = PublicKey.findProgramAddressSync([Buffer.from('drop'), hash], program);
 const senderToken = getAssociatedTokenAddressSync(mint, sender); const vault = getAssociatedTokenAddressSync(mint, drop, true);
 const data = cancel ? Buffer.concat([await discriminator('cancel_drop'), hash]) : (() => { const n = Buffer.alloc(8); n.writeBigUInt64LE(amount); return n; })();
 const keys = [{pubkey:sender,isSigner:true,isWritable:true},{pubkey:senderToken,isSigner:false,isWritable:true},{pubkey:mint,isSigner:false,isWritable:false},{pubkey:drop,isSigner:false,isWritable:true},{pubkey:vault,isSigner:false,isWritable:true},{pubkey:TOKEN_PROGRAM_ID,isSigner:false,isWritable:false}];
 if (!cancel) keys.push({pubkey:ASSOCIATED_TOKEN_PROGRAM_ID,isSigner:false,isWritable:false},{pubkey:SystemProgram.programId,isSigner:false,isWritable:false});
 const bytes = cancel ? data : Buffer.concat([await discriminator('create_drop'), hash, data, authority.toBuffer()]);
 const tx = new Transaction(); if (cancel) tx.add(createAssociatedTokenAccountIdempotentInstruction(sender, senderToken, sender, mint)); tx.add(new TransactionInstruction({programId:program,keys,data:bytes})); tx.feePayer = sender; const {blockhash} = await rpc.getLatestBlockhash('confirmed'); tx.recentBlockhash = blockhash; return tx;
}
