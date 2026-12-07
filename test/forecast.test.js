import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forecastWeek } from '../src/forecast.js'

test('a forecast requires a sufficiently complete and active history',()=>{
  assert.equal(forecastWeek(Array(18).fill(100)),null)
  assert.equal(forecastWeek([...Array(36).fill(0),900]),null)
})

test('the forecast selects a seasonal model when it best predicts actual weekly demand',()=>{
  const pattern=[700,400,1800,0,1300,8000,2300]
  const series=Array.from({length:42},(_,day)=>pattern[day%7])
  const result=forecastWeek(series)
  assert.equal(result.model,'Padrão semanal')
  assert.equal(result.sample,42)
  assert.ok(result.error<500)
  assert.ok(result.days[5]>result.days[1])
  assert.equal(result.total,result.days.reduce((total,value)=>total+value,0))
})
