// Refeições: [alimento, kcal por 100 g, gramas da porção-base]
// "parte" = fatia da meta calórica diária que a refeição deve cobrir (soma = 1).
const REFEICOES = [
  { id: 'cafe', bloco: 'Café da manhã', parte: 0.25, itens: [['Pão integral', 250, 50], ['Ovo mexido', 160, 100], ['Mamão', 45, 150]] },
  { id: 'almoco', bloco: 'Almoço', parte: 0.35, itens: [['Arroz cozido', 130, 150], ['Feijão cozido', 76, 100], ['Frango grelhado', 165, 120], ['Salada de folhas', 15, 80], ['Azeite', 884, 5]] },
  { id: 'lanche', bloco: 'Lanches', parte: 0.15, itens: [['Iogurte natural', 60, 170], ['Banana', 90, 100], ['Aveia', 390, 20]] },
  { id: 'jantar', bloco: 'Jantar', parte: 0.25, itens: [['Omelete de legumes', 150, 150], ['Batata-doce cozida', 86, 150], ['Salada de folhas', 15, 100]] }
];

// Exercícios: coloque o vídeo no campo "video".
//  - Arquivo local: salve em public/videos/ e use 'videos/supino.mp4'
//  - YouTube: use o link de incorporação, ex.: 'https://www.youtube.com/embed/ID_DO_VIDEO'
const TREINOS = [
  { id: 'cardio', nome: 'Cardio', exercicios: [
    { id: 'c1', nome: 'Caminhada rápida', info: '20 minutos', kcal: 100, video: 'https://www.youtube.com/watch?v=pRvzvfxUrK4' },
    { id: 'c2', nome: 'Corrida leve', info: '15 minutos', kcal: 150, video: 'https://www.youtube.com/watch?v=9OCjXQNRXg4' }
  ] },
  { id: 'musc', nome: 'Musculação', exercicios: [
    { id: 'm1', nome: 'Supino reto', info: '4 séries de 10 repetições', kcal: 50, video: 'https://www.youtube.com/watch?v=EZMYCLKuGow' },
    { id: 'm2', nome: 'Agachamento livre', info: '4 séries de 12 repetições', kcal: 60, video: 'https://www.youtube.com/watch?v=zgk71dUUt0Y' },
    { id: 'm3', nome: 'Remada curvada', info: '4 séries de 10 repetições', kcal: 50, video: 'https://www.youtube.com/watch?v=TfxJMertfsw' },
    { id: 'm4', nome: 'Desenvolvimento com halteres', info: '3 séries de 12 repetições', kcal: 40, video: 'https://www.youtube.com/watch?v=eufDL9MmF8A' },
    { id: 'm5', nome: 'Rosca direta', info: '3 séries de 12 repetições', kcal: 30, video: 'https://www.youtube.com/watch?v=Q8TqfD8E7BU' },
    { id: 'm6', nome: 'Tríceps na polia', info: '3 séries de 12 repetições', kcal: 30, video: 'https://www.youtube.com/watch?v=dTqDKC0D6P4' }
  ] },
  { id: 'along', nome: 'Alongamento', exercicios: [
    { id: 'a1', nome: 'Pernas e quadril', info: '5 minutos', kcal: 15, video: 'https://www.youtube.com/watch?v=dwJKxbZM46Y' },
    { id: 'a2', nome: 'Pescoço e ombros', info: '5 minutos', kcal: 15, video: 'https://www.youtube.com/watch?v=kxfQD9Q56xE&t=105s' },
    { id: 'a3', nome: 'Costas e braços', info: '5 minutos', kcal: 10, video: 'https://www.youtube.com/watch?v=-EvsDX_8afI' }
  ] }
];

// ===== Treinador virtual (chatbot): focos, níveis e banco de exercícios =====
// "qtd" = quantos exercícios de cada grupo entram na ficha (a ordem do BANCO define a prioridade).
const FOCOS = {
  cardio: { nome: 'Cardio e resistência', qtd: { cardio: 3, musc: 2, along: 2 } },
  forca: { nome: 'Força e massa muscular', qtd: { cardio: 1, musc: 6, along: 2 } },
  equilibrado: { nome: 'Treino equilibrado', qtd: { cardio: 2, musc: 4, along: 3 } },
  mobilidade: { nome: 'Mobilidade e alongamento', qtd: { cardio: 1, musc: 2, along: 3 } }
};
const NIVEIS = {
  iniciante: { rotulo: 'Iniciante', mult: 1, series: '3 séries de 12 repetições' },
  intermediario: { rotulo: 'Intermediário', mult: 1.2, series: '4 séries de 10 repetições' },
  avancado: { rotulo: 'Avançado', mult: 1.4, series: '5 séries de 8 repetições' }
};
// Os ids c1..a3 coincidem com os da ficha padrão (as marcações do dia continuam valendo).
// Exercícios novos ficam sem vídeo ("Vídeo em breve"); o treinador pode colar um link depois.
const BANCO = [
  { id: 'c1', grupo: 'cardio', nome: 'Caminhada rápida', min: 20, kcal: 100, video: 'https://www.youtube.com/watch?v=pRvzvfxUrK4' },
  { id: 'c2', grupo: 'cardio', nome: 'Corrida leve', min: 15, kcal: 150, video: 'https://www.youtube.com/watch?v=9OCjXQNRXg4' },
  { id: 'c3', grupo: 'cardio', nome: 'Bicicleta ergométrica', min: 20, kcal: 140, video: '' },
  { id: 'c4', grupo: 'cardio', nome: 'Pular corda', min: 10, kcal: 110, video: '' },
  { id: 'm1', grupo: 'musc', nome: 'Supino reto', kcal: 50, video: 'https://www.youtube.com/watch?v=EZMYCLKuGow' },
  { id: 'm2', grupo: 'musc', nome: 'Agachamento livre', kcal: 60, video: 'https://www.youtube.com/watch?v=zgk71dUUt0Y' },
  { id: 'm3', grupo: 'musc', nome: 'Remada curvada', kcal: 50, video: 'https://www.youtube.com/watch?v=TfxJMertfsw' },
  { id: 'm4', grupo: 'musc', nome: 'Desenvolvimento com halteres', kcal: 40, video: 'https://www.youtube.com/watch?v=eufDL9MmF8A' },
  { id: 'm5', grupo: 'musc', nome: 'Rosca direta', kcal: 30, video: 'https://www.youtube.com/watch?v=Q8TqfD8E7BU' },
  { id: 'm6', grupo: 'musc', nome: 'Tríceps na polia', kcal: 30, video: 'https://www.youtube.com/watch?v=dTqDKC0D6P4' },
  { id: 'm7', grupo: 'musc', nome: 'Afundo', kcal: 40, video: '' },
  { id: 'm8', grupo: 'musc', nome: 'Flexão de braço', kcal: 40, video: '' },
  { id: 'a1', grupo: 'along', nome: 'Pernas e quadril', min: 5, kcal: 15, video: 'https://www.youtube.com/watch?v=dwJKxbZM46Y' },
  { id: 'a2', grupo: 'along', nome: 'Pescoço e ombros', min: 5, kcal: 15, video: 'https://www.youtube.com/watch?v=kxfQD9Q56xE&t=105s' },
  { id: 'a3', grupo: 'along', nome: 'Costas e braços', min: 5, kcal: 10, video: 'https://www.youtube.com/watch?v=-EvsDX_8afI' }
];

module.exports = { REFEICOES, TREINOS, FOCOS, NIVEIS, BANCO };
