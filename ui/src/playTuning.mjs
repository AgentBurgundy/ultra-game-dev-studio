// Copy into a trusted game's development build. The game binds one setting to
// explicit read/write callbacks. Imported JSON never picks a property to mutate.
export function tuningSession({build,route,setting},{read,write}){
  const {key,unit,min,max,step}=setting;
  const valid=n=>Number.isFinite(n)&&n>=min&&n<=max&&Math.abs((n-min)/step-Math.round((n-min)/step))<1e-6;
  let original=read(),applied=original;
  if(![min,max,step].every(Number.isFinite)||step<=0||step>max-min||!valid(original)||original!==setting.value)
    throw Error('The game and the declared setting must agree.');
  function preview(n){
    if(!valid(n))throw Error('Value is outside the declared range or step.');
    if(read()!==applied)throw Error('The setting changed outside this preview.');
    if(n!==applied){
      write(n);
      if(read()!==n)throw Error('Game did not apply this setting.');
      applied=n;
    }
    return n;
  }
  function check(diff){
    if(!diff||diff.build!==build||diff.route!==route||diff.property!==key||diff.unit!==unit||
      diff.from!==original||diff.to===original||!valid(diff.to))throw Error('Diff does not match the current setting.');
    return diff.to;
  }
  return {
    preview,
    previewDiff:diff=>preview(check(diff)),
    restore:()=>preview(original),
    accept(diff){
      if(check(diff)!==applied||read()!==applied)throw Error('Preview this exact change first.');
      original=applied;
      return original;
    }
  };
}
