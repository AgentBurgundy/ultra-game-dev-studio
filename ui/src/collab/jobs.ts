import type {Job} from '../specialists';

export const teamPlanningPrefix='Ultra Teams planning v1 · ';
export const teamPlanning=(j:Job)=>j.spec.role==='orchestrator'&&!!j.spec.prompt?.startsWith(teamPlanningPrefix);
export const teamWorker=(j:Job)=>teamPlanning(j)||j.spec.goal?.startsWith('Ultra Teams assignment v1 · ');
