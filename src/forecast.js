const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length
const models=[
  {name:'Média recente',fit:values=>()=>mean(values.slice(-14))},
  {name:'Tendência recente',fit:values=>{
    const level=values.reduce((prior,value)=>0.23*value+0.77*prior)
    return ()=>level
  }},
  {name:'Padrão semanal',fit:values=>{
    const typical=mean(values.slice(-28))
    const recent=values.slice(-42)
    const weeks=Array.from({length:7},(_,day)=>{
      const matching=recent.filter((_,index)=>(index-recent.length-day)%7===0)
      return (matching.reduce((sum,value)=>sum+value,0)+typical)/(matching.length+1)
    })
    return offset=>weeks[offset%7]
  }}
]

export function forecastWeek(values) {
  if (values.length<21 || values.filter(value=>value>0).length<5) return null
  const ranked=models.map(model=>{
    const evaluation=values.slice(-7).map((actual,day)=>{
      const sample=values.slice(0,values.length-7+day)
      return Math.abs(actual-model.fit(sample)(0))
    })
    return {model,error:mean(evaluation)}
  }).sort((a,b)=>a.error-b.error)
  const {model,error}=ranked[0]
  const predict=model.fit(values)
  const days=Array.from({length:7},(_,day)=>Math.round(predict(day)))
  return {days,total:days.reduce((sum,value)=>sum+value,0),error:Math.round(error),model:model.name,sample:values.length}
}
