import type { Messages } from './index.ts';

export const fr = {
  texts: {
    ok: 'La photo semble bonne.',
    'decode-failed': 'Reprenez une photo. Celle-ci ne s\'ouvre pas.',
    'decode-unsupported': 'Choisissez une photo JPEG ou PNG. Ce fichier ne peut pas être lu.',
    'decode-too-large': 'Prenez une photo plus petite. Celle-ci est trop grande.',
    'too-small': 'Rapprochez-vous. Le tableau doit remplir la photo.',
    'low-resolution': 'Rapprochez-vous si possible. Le tableau est petit sur la photo.',
    'not-a-chart': 'Photographiez le tableau entier, net et bien éclairé. Nous ne le voyons pas.',
    'form-not-supported': 'Seuls les tableaux Creighton sont lus pour l’instant. Ceci est un tableau {form}.',
    'no-grid': 'Posez le tableau à plat, bien éclairé, et photographiez la page entière.',
    'too-dark': 'Reprenez la photo avec plus de lumière. Elle est trop sombre.',
    'chart-cut': 'Photographiez le tableau entier. Une partie est hors de la photo.',
    'chart-cut-side': 'Photographiez le tableau entier. Il semble coupé {side}.',
    'columns-missing': 'Vérifiez la photo. Des colonnes manquent {side}.',
    'rows-missing': 'Vérifiez la photo. Des lignes manquent {side}.',
    'rows-covered': 'Vérifiez la photo. Des lignes sont couvertes ou ne se voient pas.',
    'placement-not-proven': 'Photographiez le tableau entier, à plat, de plus près. Les jours ne sont pas nets.',
    tilted: 'Gardez le tableau droit sur la photo. Il sera plus facile à lire.',
    'too-tilted': 'Reprenez la photo avec le tableau bien droit. Il est penché.',
    blurred: 'Reprenez la photo sans bouger. Elle semble floue.',
    'not-checked': 'Envoyez la photo si elle est nette. Elle n\'a pas été vérifiée sur cet appareil.',
    retake: 'Reprendre la photo',
    send: 'Envoyer',
    'send-anyway': 'Envoyer quand même'
  },
  sides: { left: 'à gauche', right: 'à droite', top: 'en haut', bottom: 'en bas' }
} satisfies Messages;
