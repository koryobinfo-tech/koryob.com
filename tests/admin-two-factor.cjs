'use strict';
// Tests run entirely in a disposable in-memory DB and never create real MFA credentials.
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const {initializeAdminTwoFactor,createAdminTwoFactor,hotp,
  encrypt,decrypt,verifyTotp}=require('../admin-two-factor');
async function run(){
  const before=process.env.ADMIN_2FA_ENCRYPTION_KEY;
  const db=new DatabaseSync(':memory:');
  try{
    await initializeAdminTwoFactor(db,null);
    const mfa=createAdminTwoFactor({db,pool:()=>null});
    delete process.env.ADMIN_2FA_ENCRYPTION_KEY;
    assert.deepEqual(await mfa.status(),{enabled:false,available:false});
    await assert.rejects(()=>mfa.begin('session','owner'),/key/);
    process.env.ADMIN_2FA_ENCRYPTION_KEY=crypto.randomBytes(32).toString('hex');
    assert.deepEqual(await mfa.status(),{enabled:false,available:true});
    const begin=await mfa.begin('session','owner');
    assert.match(begin.secret,/^[A-Z2-7]{32}$/);
    assert.ok(begin.otpauthUrl.startsWith('otpauth://totp/'));
    assert.equal(await mfa.confirm('wrong','000000'),null);
    assert.equal(await mfa.confirm('session','invalid'),null);
    const currentStep=Math.floor(Date.now()/30000);
    const currentCode=hotp(begin.secret,currentStep);
    assert.equal(verifyTotp(begin.secret,currentCode),currentStep);
    const enabled=await mfa.confirm('session',currentCode);
    assert.equal(enabled.recoveryCodes.length,8);
    assert.deepEqual(await mfa.status(),{enabled:true,available:true});
    assert.equal(db.prepare('SELECT COUNT(*) n FROM admin_second_factor').get().n,1);
    const row=db.prepare('SELECT * FROM admin_second_factor').get();
    assert.ok(!row.secret_ciphertext.includes(begin.secret),'Secret must be encrypted at rest');
    assert.ok(!row.recovery_hashes.includes(enabled.recoveryCodes[0]));
    assert.equal(await mfa.verifyAndConsume(currentCode),true);
    assert.equal(await mfa.verifyAndConsume(currentCode),false,'TOTP replay must fail');
    assert.equal(await mfa.verifyAndConsume(enabled.recoveryCodes[0]),true);
    assert.equal(await mfa.verifyAndConsume(enabled.recoveryCodes[0]),false,'Recovery code is one-time');
    assert.equal(await mfa.verifyAndConsume('BAD-CODE'),false);
    const secret='test-encryption-string';
    const encrypted=encrypt(secret,Buffer.from(process.env.ADMIN_2FA_ENCRYPTION_KEY,'hex'));
    assert.equal(decrypt(encrypted,Buffer.from(process.env.ADMIN_2FA_ENCRYPTION_KEY,'hex')),secret);
    assert.throws(()=>decrypt(encrypted,crypto.randomBytes(32)));
    const recovered=await mfa.verifyAndConsume(enabled.recoveryCodes[1]);
    assert.equal(recovered,true);
    await mfa.disable();
    assert.deepEqual(await mfa.status(),{enabled:false,available:true});
    console.log('Admin 2FA passed: enrollment, encryption, OTP replay, one-time recovery, fail closed, disable.');
  }finally{
    db.close();
    if(before===undefined)delete process.env.ADMIN_2FA_ENCRYPTION_KEY;
    else process.env.ADMIN_2FA_ENCRYPTION_KEY=before;
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
