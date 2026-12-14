import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import ts from 'typescript';

const source = readFileSync('src/customPreload.ts', 'utf8');
const adapter = ts.transpileModule(source.slice(source.indexOf('interface NativeQuotaSnapshot'), source.indexOf('interface ProviderPreset')),
  { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const windows: JSDOM[] = [];
afterEach(() => windows.splice(0).forEach((dom) => dom.window.close()));
function fixture(orchestrator = false) {
  const dom = new JSDOM(`<button aria-label="Select model, current: ${orchestrator ? 'Orchestrator Opus' : 'Gemini'}"></button>`, { runScripts: 'outside-only' });
  windows.push(dom);
  const original = { value: 42, modelId: 'official', quotaInfo: { remainingFraction: 0 } };
  const reserve = { value: 10001, modelId: 'custom-deepseek' };
  const picker = { selectedModel: original, modelOptions: [original, reserve], locked: false,
    setSelectedModel: vi.fn(), orchestratorPick: { model: 'default' as number | string, select: vi.fn() }, refreshModels: vi.fn() };
  picker.setSelectedModel.mockImplementation((model) => { picker.selectedModel = model; });
  picker.orchestratorPick.select.mockImplementation((value) => { picker.orchestratorPick.model = value; });
  const composer = { cascadeId: 'structured-chat', draftScopeKey: 'draft-project', inExistingConversation: true,
    currentModelConfig: original, hasQuotaOrCredits: false, isRunning: false };
  const service = { startCascade: vi.fn(async (request) => ({ cascadeId: request.cascadeId })),
    sendUserCascadeMessage: vi.fn(), cancelCascadeInvocation: vi.fn() };
  Object.assign(dom.window.document.querySelector('button')!, { __reactFiber$test: {
    memoizedProps: picker, return: { memoizedProps: composer, return: { memoizedProps: { value: service } } },
  } });
  const context = dom.getInternalVMContext();
  runInContext(adapter, context);
  const call = (command: string, parameters: Record<string, unknown> = {}) => {
    Object.assign(context, { command, parameters });
    return runInContext('nativeQuotaUI(command, parameters)', context);
  };
  return { dom, picker, composer, original, reserve, service, call };
}
describe('native 2.40 quota adapter', () => {
  it.each([false, true])('binds an exhausted new draft only to the matching native creation result (orchestrator=%s)', async (orchestrator) => {
    const { call, composer, service, reserve } = fixture(orchestrator);
    composer.cascadeId = ''; composer.inExistingConversation = false;
    expect(call('arm-draft', { catalogId: reserve.modelId })).toBe(reserve.value);
    const id = '11111111-1111-4111-8111-111111111111';
    const request = { cascadeId: id, requestedModel: reserve.value };
    await service.startCascade(request);
    const result = call('drain-drafts');
    expect(result.created).toHaveLength(1);
    expect(result.created[0]).toMatchObject({ conversationId: id, originalModel: 'official', quotaBlocked: true,
      reserveValue: reserve.value, mode: orchestrator ? 'orchestrator' : 'single', selection: { modelValue: 42 } });
    expect(call('drain-drafts').created).toEqual([]);
  });
  it('never binds a different requested model or a fork to an exhausted draft', async () => {
    const { call, composer, service, reserve } = fixture();
    composer.cascadeId = ''; composer.inExistingConversation = false;
    call('arm-draft', { catalogId: reserve.modelId });
    const id = '11111111-1111-4111-8111-111111111111';
    await service.startCascade({ cascadeId: id, requestedModel: 777 });
    await service.startCascade({ cascadeId: id, requestedModel: reserve.value, baseTrajectoryIdentifier: {} });
    expect(call('drain-drafts').created).toEqual([]);
  });
  it('drops pending draft identity after a manual model selection or navigation', async () => {
    const { call, composer, picker, service, reserve, original } = fixture();
    composer.cascadeId = ''; composer.inExistingConversation = false;
    call('arm-draft', { catalogId: reserve.modelId });
    picker.selectedModel = original;
    await service.startCascade({ cascadeId: '11111111-1111-4111-8111-111111111111', requestedModel: original.value });
    expect(call('drain-drafts').created).toEqual([]);
    call('arm-draft', { catalogId: reserve.modelId });
    composer.cascadeId = 'existing'; composer.inExistingConversation = true;
    await service.startCascade({ cascadeId: '22222222-2222-4222-8222-222222222222', requestedModel: reserve.value });
    expect(call('drain-drafts').created).toEqual([]);
  });
  it('reads structured conversation and exact zero quota without prompt inspection', () => {
    const { call } = fixture();
    expect(call('inspect')).toMatchObject({ supported: true, conversationId: 'structured-chat', quotaBlocked: true, remainingFraction: 0 });
  });
  it.each([false, true])('switches through the native callback (orchestrator=%s)', (orchestrator) => {
    const { call, picker, reserve } = fixture(orchestrator);
    expect(call('switch', { catalogId: reserve.modelId })).toBe(reserve.value);
    if (orchestrator) { expect(picker.orchestratorPick.select).toHaveBeenCalledWith(reserve.value); expect(picker.setSelectedModel).not.toHaveBeenCalled(); }
    else expect(picker.setSelectedModel).toHaveBeenCalledWith(reserve);
  });
  it('does not switch during execution, for temporary limits, or to a disabled reserve', () => {
    const { call, composer, reserve } = fixture();
    composer.isRunning = true;
    expect(call('switch', { catalogId: reserve.modelId })).toBe(false);
    composer.isRunning = false; composer.currentModelConfig.quotaInfo.remainingFraction = 0.5;
    expect(call('switch', { catalogId: reserve.modelId })).toBe(false);
  });
  it('fails closed if the native component contract or sole composer is missing', () => {
    const { call, dom } = fixture();
    dom.window.document.body.append(dom.window.document.querySelector('button')!.cloneNode());
    expect(call('inspect')).toEqual({ supported: false });
  });
  it('preserves a manual model choice and restores only after native quota recovery', () => {
    const { call, picker, original, reserve } = fixture();
    const selection = { modelValue: original.value, reserveValue: reserve.value };
    picker.selectedModel = { ...original, value: 777 };
    expect(call('restore', { selection })).toBe(false);
    picker.selectedModel = { ...original, value: reserve.value };
    expect(call('restore', { selection })).toBe(false);
    original.quotaInfo.remainingFraction = 1;
    expect(call('restore', { selection })).toBe(true);
    expect(picker.setSelectedModel).toHaveBeenCalledWith(original);
  });
});
