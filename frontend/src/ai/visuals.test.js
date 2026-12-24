import { expect, it } from 'vitest'
import {parseTree,parseGraph} from './visuals'
it('拒绝不可渲染的模型返回和过深的树',()=>{
  expect(()=>parseGraph({nodes:[{id:1,label:{}}]})).toThrow()
  expect(()=>parseTree({title:'主题',children:'内容'})).toThrow()
  let data = {title:'主题'}
  for(let i=0;i<10;i++) data={title:'主题',children:[data]}
  expect(()=>parseTree(data)).toThrow()
  expect(parseTree({title:'主题',children:[{title:'内容'}]}).children).toHaveLength(1)
})
