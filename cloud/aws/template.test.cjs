'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const crypto=require('node:crypto');
const {compileFunction}=require('node:vm');
const {render}=require('./template.cjs');
const file=name=>readFileSync(join(__dirname,name),'utf8').replace(/\r\n/g,'\n');
const artifact=file('ultra-teams.json');
const {Resources:r,Parameters,Outputs}=JSON.parse(artifact);
const service=r.TeamService.Properties;

test('the uploaded template contains the exact tested Lambda handler',()=>{
  assert.equal(artifact,render(),'Run node cloud/aws/template.cjs to regenerate the template.');
  assert.equal(service.Code.ZipFile,file('service.cjs'));
  assert.equal(service.Handler,'index.handler');
  assert.equal(service.Runtime,'nodejs24.x');
  assert.deepEqual(service.Environment.Variables,{
    TABLE_NAME:{Ref:'Boards'},OWNER_KEY:{Ref:'OwnerKey'},PAID_THROUGH:{Ref:'PaidThrough'},
  });
  assert.ok(!('Default' in Parameters.OwnerKey));
  const key=new RegExp(Parameters.OwnerKey.AllowedPattern);
  assert.ok(key.test('e'.repeat(64)));
  assert.ok(!key.test('f'.repeat(65))&&!key.test('owner')&&!key.test(''));
});

test('the published stack starts with hosted access disabled',()=>{
  assert.equal(Parameters.PaidThrough.Type,'String');
  assert.equal(Parameters.PaidThrough.Default,'0');
  const valid=new RegExp(Parameters.PaidThrough.AllowedPattern);
  assert.ok(valid.test('0')&&valid.test('1900000000'));
  for(const invalid of ['','1','0000000001','1900000000000','1900000000.0',' 1900000000','true'])
    assert.equal(valid.test(invalid),false);
});

test('one throttled signed POST route supports the Studio desktop origins',()=>{
  const find=type=>Object.values(r).filter(resource=>resource.Type===type);
  assert.equal(find('AWS::ApiGatewayV2::Route').length,1);
  assert.equal(find('AWS::Lambda::Permission').length,1);
  assert.equal(find('AWS::Lambda::Url').length,0);
  assert.equal(r.TeamRoute.Properties.RouteKey,'POST /v1');
  const cors=r.TeamApi.Properties.CorsConfiguration;
  assert.deepEqual(cors.AllowOrigins,['http://tauri.localhost','https://tauri.localhost']);
  assert.deepEqual(cors.AllowMethods,['POST']);
  assert.deepEqual(cors.AllowHeaders,['content-type']);
  assert.ok(!cors.AllowCredentials);
  const stage=r.TeamStage.Properties;
  assert.equal(stage.StageName,'$default');
  assert.ok(stage.AutoDeploy&&stage.DefaultRouteSettings.ThrottlingRateLimit>0);
  const integration=r.TeamIntegration.Properties;
  assert.equal(integration.PayloadFormatVersion,'2.0');
  assert.ok(integration.TimeoutInMillis>service.Timeout*1000&&integration.TimeoutInMillis<20000);
  const permission=r.InvokeTeamService.Properties;
  assert.deepEqual(permission.FunctionName,integration.IntegrationUri);
  assert.equal(permission.Principal,'apigateway.amazonaws.com');
  assert.equal(permission.SourceAccount.Ref,'AWS::AccountId');
  assert.equal(permission.SourceArn['Fn::Sub'],
    'arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${TeamApi}/$default/POST/v1');
});

test('data is retained and scoped writes require a transaction',()=>{
  const table=r.Boards.Properties;
  assert.equal(table.BillingMode,'PAY_PER_REQUEST');
  assert.deepEqual(table.KeySchema,[{AttributeName:'pk',KeyType:'HASH'}]);
  assert.deepEqual(table.TimeToLiveSpecification,{AttributeName:'expires',Enabled:true});
  assert.ok(table.SSESpecification.SSEEnabled&&table.PointInTimeRecoverySpecification.PointInTimeRecoveryEnabled);
  assert.equal(r.Boards.DeletionPolicy,'RetainExceptOnCreate');
  assert.equal(r.Boards.UpdateReplacePolicy,'Retain');
  const role=r.ServiceRole.Properties;
  assert.ok(!role.ManagedPolicyArns);
  const policies=role.Policies.flatMap(p=>p.PolicyDocument.Statement);
  const actions=policies.flatMap(p=>[p.Action].flat());
  assert.deepEqual(actions.sort(),['dynamodb:GetItem','dynamodb:PutItem','dynamodb:DeleteItem',
    'dynamodb:ConditionCheckItem','logs:CreateLogStream','logs:PutLogEvents'].sort());
  for(const p of policies){
    const log=[p.Action].flat().every(a=>a.startsWith('logs:'));
    assert.deepEqual(p.Resource,{'Fn::GetAtt':[log?'ServiceLogs':'Boards','Arn']});
    if(!log&&p.Action!=='dynamodb:GetItem')
      assert.equal(p.Condition.StringEquals['dynamodb:EnclosingOperation'],'TransactWriteItems');
  }
  assert.equal(service.LoggingConfig.LogGroup.Ref,'ServiceLogs');
  assert.equal(r.ServiceLogs.Properties.RetentionInDays,7);
});

test('the deployed entry point verifies a signed request before creating a board',async()=>{
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'});
  const spki=publicKey.export({type:'spki',format:'der'});
  const env={TABLE_NAME:'fixture',OWNER_KEY:crypto.createHash('sha256').update(spki).digest('hex')};
  const calls=[];
  class Command{constructor(input){this.input=input}}
  const sdk={
    GetItemCommand:class extends Command{},
    TransactWriteItemsCommand:class extends Command{},
    DynamoDBClient:class{async send(command){calls.push(command.input);return {}}},
  };
  function deployed(variables){
    const entry={};
    compileFunction(service.Code.ZipFile,['exports','require','process'])(entry,id=>{
      if(id==='node:crypto')return crypto;
      assert.equal(id,'@aws-sdk/client-dynamodb');
      return sdk;
    },{env:variables});
    return entry.handler;
  }
  const url=new URL(Outputs.TeamEndpoint.Value['Fn::Sub'].replace('${TeamApi}','abc1234567')
    .replace('${AWS::Region}','us-east-1').replace('${AWS::URLSuffix}','amazonaws.com'));
  const board=crypto.randomUUID();
  const data=JSON.stringify({id:board,version:1,engine:'Auto',name:'Game',tasks:[],templates:[],brief:null,events:[]});
  const message=JSON.stringify({aud:url.href,at:Date.now(),nonce:crypto.randomUUID(),board,action:'create',name:'PC',data});
  const signature=crypto.sign('sha256',Buffer.from(message),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64');
  const event={
    requestContext:{domainName:url.hostname,http:{method:r.TeamRoute.Properties.RouteKey.split(' ')[0]}},
    rawPath:url.pathname,body:JSON.stringify({message,publicKey:spki.toString('base64'),signature}),
  };
  assert.equal((await deployed(env)(event)).statusCode,402);
  assert.equal((await deployed({...env,PAID_THROUGH:Parameters.PaidThrough.Default})(event)).statusCode,402);
  const paidThrough=Math.floor(Date.now()/1000)+600;
  const handler=deployed({...env,PAID_THROUGH:String(paidThrough)});
  assert.equal((await handler({...event,body:event.body.replace('Game','Other')})).statusCode,403);
  assert.equal(calls.length,0);
  const response=await handler(event);
  assert.equal(response.statusCode,200);
  assert.equal(JSON.parse(response.body).data,data);
  assert.equal(JSON.parse(response.body).paidThrough,paidThrough);
  assert.equal(calls[0].TableName,'fixture');
  assert.ok(calls[1].TransactItems.some(row=>row.Put?.TableName==='fixture'&&row.Put.Item.doc.S===data));
});
