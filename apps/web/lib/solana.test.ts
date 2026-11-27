import {test, mock} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Keypair, PublicKey} from '@solana/web3.js';
import {amountUnits, buildDrop, generateCode, hashCode, rpc} from './solana';

test('claim codes are mobile-friendly and normalize before hashing', async () => {
 for(let i=0;i<100;i++) assert.match(generateCode(), /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789#@$&!]{8}$/);
 assert.deepEqual(await hashCode(' ab23#@z! '), createHash('sha256').update('AB23#@Z!').digest());
});
test('amounts are converted exactly and invalid amounts are rejected', () => {
 assert.equal(amountUnits('15.000001'), 15000001n);
 for(const invalid of ['0','-1','1.0000001','1e4','NaN','']) assert.throws(() => amountUnits(invalid));
});
test('create and cancel encode the same drop PDA and never put the code in transaction data', async () => {
 const sender = Keypair.generate().publicKey; const program = Keypair.generate().publicKey; const authority = Keypair.generate().publicKey;
 process.env.NEXT_PUBLIC_ESCROW_PROGRAM_ID=program.toBase58();process.env.NEXT_PUBLIC_CLAIM_AUTHORITY=authority.toBase58();
 const blockhash=Keypair.generate().publicKey.toBase58();
 const method=mock.method(rpc,'getLatestBlockhash',async()=>({blockhash,lastValidBlockHeight:123}));
 try {
  const code='AB23#@Z!';const digest=createHash('sha256').update(code).digest();const [pda]=PublicKey.findProgramAddressSync([Buffer.from('drop'),digest],program);
  const create=(await buildDrop(sender,code,15000001n)).instructions[0]; const cancel=(await buildDrop(sender,code,0n,true)).instructions[1];
  assert.equal(create.keys[3].pubkey.toBase58(),pda.toBase58());assert.equal(cancel.keys[3].pubkey.toBase58(),pda.toBase58());
  assert.deepEqual(create.data.subarray(8,40),digest);assert.equal(create.data.readBigUInt64LE(40),15000001n);assert.deepEqual(create.data.subarray(48),authority.toBuffer());
  assert.deepEqual(cancel.data.subarray(8),digest);assert.equal(create.data.includes(Buffer.from(code)),false);assert.equal(cancel.data.includes(Buffer.from(code)),false);
 } finally {method.mock.restore();}
});
