/**
 * What makes each Sunday its own: who comes, how the afternoon opens, what goes wrong and who says what about it.
 * Pure data; the game, the people and the event director read it. Every trouble is announced, can be beaten,
 * and none can leave a table impossible (see events.ts).
 */
import type { CharacterId } from './dialogue/types';
import type { EventKind } from './events';

export interface Show {
  /** Who is at the table. Pancho counts: he is the one who eats what falls. */
  cast: readonly CharacterId[];
  /** Who speaks for the table when the verdict comes. */
  host: CharacterId;
  /** 'frio': the hearth is cold, wood and paper, light it yourself. 'brasas': somebody came early and left embers ready. */
  opening: 'frio' | 'brasas';
  /** The trouble this table can bring; `first` is its own and always comes, the rest are drawn as the afternoon goes. */
  first: EventKind; kinds: readonly EventKind[];
  /** Said as the run starts, one after another. */
  intro: readonly [CharacterId, string][];
  /** One line on the levels card, so the five read different before they are played. */
  tag: string;
}

const FAMILIA: CharacterId[] = ['vieja', 'viejo', 'ruben', 'tincho', 'caro', 'primo', 'pancho'];
export const SHOWS: Record<string, Show> = {
  familia: {
    cast: FAMILIA, host: 'vieja', opening: 'frio', first: 'pelota', kinds: ['humo', 'pelota'],
    intro: [['vieja', 'Hijo, el fuego es tuyo. Nosotros ponemos la mesa y la paciencia.'], ['viejo', 'Despacito. El fuego no se apura.']],
    tag: 'El fuego lo prendés vos, desde cero.',
  },
  pibes: {
    cast: ['tincho', 'caro', 'ruben', 'pancho'], host: 'tincho', opening: 'brasas', first: 'manoteo', kinds: ['manoteo', 'rueda', 'humo'],
    intro: [['tincho', 'Llegué temprano y te prendí el fuego. Ya sé, ya sé. Anotalo.'], ['caro', 'El resto está adentro mirando el partido. Cuando huelan, salen.'], ['ruben', 'A mí nadie me invitó, pero en un asado de pibes hace falta un adulto.']],
    tag: 'El Tincho ya prendió el fuego. Cuidá la tabla: los pibes pican.',
  },
  suegro: {
    cast: ['suegro', 'caro', 'vieja', 'viejo', 'pancho'], host: 'suegro', opening: 'frio', first: 'suegro', kinds: ['suegro', 'humo'],
    intro: [['caro', 'Papá, él es el que te dije. Portate bien.'], ['suegro', 'Héctor. Mucho gusto. Prendé nomás, que yo miro.'], ['vieja', 'Ponete cómodo, Héctor. Mi hijo hace un asado que... bueno, ya va a ver.']],
    tag: 'Don Héctor se acerca a mirar. Con él al lado, nada de pinchar ni dar vueltas de más.',
  },
  abuela: {
    cast: ['abuela', 'vieja', 'viejo', 'ruben', 'tincho', 'caro', 'primo', 'pancho'], host: 'abuela', opening: 'brasas', first: 'abuela', kinds: ['abuela', 'rueda', 'pelota', 'llovizna'],
    intro: [['ruben', 'Vine a las diez y te dejé las brasas hechas. Las mejores de tu vida, y no son tuyas.'], ['abuela', 'Ochenta y ocho años, mi amor. No me hagas esperar ochenta y nueve.']],
    tag: 'Las brasas ya están. La abuela va a pedir algo para picar y no espera.',
  },
  treinta: {
    cast: ['vieja', 'viejo', 'ruben', 'abuela', 'tincho', 'caro', 'primo', 'pancho'], host: 'ruben', opening: 'frio', first: 'llovizna', kinds: ['llovizna', 'pelota', 'rueda', 'manoteo', 'humo'],
    intro: [['ruben', 'Treinta. Dijiste "traé a quien quieras" y te tomaron la palabra.'], ['tincho', 'Traje hielo. Esta vez es hielo de verdad. Creo.'], ['abuela', 'Parece que va a llover, eh. Yo aviso.']],
    tag: 'Treinta platos, y el cielo amenaza. Si llueve, juntá las brasas.',
  },
};
export const showOf = (id: string): Show => SHOWS[id] ?? SHOWS.familia!;
