import { expect, test } from 'vitest';
import { arcadePad } from '../../src/ui/padNavigation';

test('the grey arcade uses the existing button order for timed and directional games', () => {
  expect(arcadePad('jump','ok',-1,false)).toEqual({ click: 0 });
  expect(arcadePad('jump','right',-1,false)).toBeNull();
  expect(arcadePad('rally','left',-1,false)).toEqual({ click: 0 });
  expect(arcadePad('rally','right',-1,false)).toEqual({ click: 1 });
  expect(arcadePad('rally','up',-1,false)).toBeNull();
  expect((['left','up','down','right'] as const).map(k => arcadePad('untitled',k,-1,false)))
    .toEqual([0,1,2,3].map(click => ({ click })));
});

test('the three choices wrap, stay focused and activate only on confirmation', () => {
  for (const id of ['pal','signal']) {
    expect(arcadePad(id,'left',-1,false)).toEqual({ focus: 2 });
    expect(arcadePad(id,'right',-1,false)).toEqual({ focus: 0 });
    expect(arcadePad(id,'left',0,false)).toEqual({ focus: 2 });
    expect(arcadePad(id,'right',2,false)).toEqual({ focus: 0 });
    expect(arcadePad(id,'ok',-1,false)).toEqual({ focus: 0 });
    expect(arcadePad(id,'ok',2,false)).toEqual({ click: 2 });
  }
});

test('B and Start always leave. Completed games wait for A to replay', () => {
  for (const id of ['pal','signal','jump','rally','untitled']) {
    for (const done of [false,true]) {
      expect(arcadePad(id,'back',0,done)).toBe('leave');
      expect(arcadePad(id,'start',-1,done)).toBe('leave');
    }
    expect(arcadePad(id,'ok',-1,true)).toBe('replay');
    expect(arcadePad(id,'right',-1,true)).toBeNull();
  }
});
