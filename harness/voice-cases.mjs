import {test} from 'node:test';
import assert from 'node:assert/strict';
import {insertSpeech} from '../ui/src/voice.ts';

test('dictation edits only the highlighted text and leaves the cursor after the insert',()=>{
  assert.deepEqual(insertSpeech('Make water blue.',5,10,'  the sky  ',80),{value:'Make the sky blue.',caret:12});
  assert.deepEqual(insertSpeech('A B',1,1,'quick',80),{value:'A quick B',caret:7});
  assert.deepEqual(insertSpeech('old words',0,9,'New idea',8),{value:'New idea',caret:8});
  assert.deepEqual(insertSpeech('Test\nagain',5,5,'this',80),{value:'Test\nthis again',caret:9});
  assert.deepEqual(insertSpeech('Hello',5,5,'!',80),{value:'Hello!',caret:6});
  assert.deepEqual(insertSpeech('🌍',2,2,'game',80),{value:'🌍 game',caret:7});
});

test('empty results and overflow never erase, truncate or send a draft',()=>{
  assert.throws(()=>insertSpeech('keep this',0,9,'  ',30),/speech/i);
  assert.throws(()=>insertSpeech('keep this',0,4,'please keep',9),/shorten/i);
  assert.throws(()=>insertSpeech('a',1,1,'b',2),/shorten/i);
});
