import {createPickupClient,type PickupRequest} from './pickupProtocol.ts';

const receive=createPickupClient();
globalThis.onmessage=(event:MessageEvent<PickupRequest>)=>globalThis.postMessage(receive(event.data));
