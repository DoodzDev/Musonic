/**
 * @file errorBoundary.test.tsx
 * @description A display error stays where it happens (#38): the neighbours are still shown.
 * @author DoodzProg
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import {Text} from 'react-native';
import TestRenderer, {act} from 'react-test-renderer';

jest.mock('../../src/theme', () => ({colors: {}, spacing: {}}));
jest.mock('../../src/i18n', () => ({useT: () => ({common: {displayError: 'title', displayErrorMessage: 'message', retry: 'retry', back: 'back'}})}));
jest.mock('../../src/components/ui/Button', () => () => null);
jest.mock('../../src/components/ui/EmptyState', () => () => null);

import ErrorBoundary, {Guarded, screenLayout} from '../../src/components/ErrorBoundary';

const texts = (tree: TestRenderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());

async function render(element: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(element); });
  return tree;
}

describe('ErrorBoundary', () => {
  let log: jest.SpyInstance;
  beforeEach(() => { log = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => log.mockRestore());

  it('leaves out the card that fails and keeps the others', async () => {
    const items: any[] = [{name: 'first'}, null, {name: 'last'}];
    const tree = await render(<>{items.map((item, i) => <Guarded key={i} render={() => <Text>{item.name.toUpperCase()}</Text>} />)}</>);
    expect(texts(tree)).toContain('FIRST');
    expect(texts(tree)).toContain('LAST');
  });

  it('tries again when the song changes', async () => {
    const Player = ({song}: {song: any}) => <Text>{song.title.trim()}</Text>;
    const at = (song: any) => <ErrorBoundary resetOn={song.id}><Player song={song} /></ErrorBoundary>;
    const tree = await render(at({id: 1}));
    expect(tree.toJSON()).toBeNull();
    await act(async () => { tree.update(at({id: 2, title: 'Good'})); });
    expect(texts(tree)).toContain('Good');
  });

  it('a screen that fails offers to go back', async () => {
    const goBack = jest.fn();
    const Broken = (): React.ReactElement => { throw new TypeError('x is null'); };
    const tree = await render(screenLayout({children: <Broken />, navigation: {canGoBack: () => true, goBack}}));
    act(() => tree.root.findByProps({label: 'back'}).props.onPress());
    expect(goBack).toHaveBeenCalled();
  });
});
