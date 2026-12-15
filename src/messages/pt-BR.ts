import type { Messages } from './index.ts';

export const ptBR = {
  texts: {
    ok: 'A foto parece boa.',
    'decode-failed': 'Tire outra foto. Esta não pode ser aberta.',
    'decode-unsupported': 'Escolha uma foto JPEG ou PNG. Este arquivo não pode ser lido.',
    'decode-too-large': 'Tire uma foto menor. Esta é grande demais.',
    'too-small': 'Chegue mais perto. O gráfico deve ocupar a foto.',
    'low-resolution': 'Chegue mais perto se puder. O gráfico está pequeno na foto.',
    'not-a-chart': 'Fotografe o gráfico inteiro, nítido, com boa luz. Não conseguimos vê-lo.',
    'form-not-supported': 'Por enquanto, só gráficos Creighton podem ser lidos. Este é um gráfico {form}.',
    'no-grid': 'Coloque o gráfico plano, com boa luz, e fotografe a página inteira.',
    'too-dark': 'Tire outra foto com mais luz. Esta está escura demais.',
    'chart-cut': 'Fotografe o gráfico inteiro. Uma parte ficou fora da foto.',
    'chart-cut-side': 'Fotografe o gráfico inteiro. Ele parece cortado {side}.',
    'columns-missing': 'Confira a foto. Faltam colunas {side}.',
    'rows-missing': 'Confira a foto. Faltam linhas {side}.',
    'rows-covered': 'Confira a foto. Algumas linhas estão cobertas ou não aparecem.',
    'placement-not-proven': 'Fotografe o gráfico inteiro, plano, mais de perto. Os dias não estão nítidos.',
    tilted: 'Mantenha o gráfico reto na foto. Fica mais fácil de ler.',
    'too-tilted': 'Fotografe o gráfico reto. Ele está inclinado.',
    blurred: 'Tire outra foto sem se mexer. Esta parece tremida.',
    'not-checked': 'Envie a foto se ela estiver nítida. Ela não foi verificada neste aparelho.',
    retake: 'Tirar outra foto',
    send: 'Enviar',
    'send-anyway': 'Enviar mesmo assim'
  },
  sides: { left: 'à esquerda', right: 'à direita', top: 'em cima', bottom: 'embaixo' }
} satisfies Messages;
