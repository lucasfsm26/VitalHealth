# VitalHealth

Plataforma web de acompanhamento de saúde e bem-estar que reúne, em uma única interface, o controle de **hidratação**, **nutrição**, **exercícios** e **sono**. O projeto nasceu como um aplicativo mobile (Android) e foi convertido em um site com backend próprio e banco de dados na nuvem.

**Demonstração online:** https://vitalhealth.onrender.com

> O site está hospedado no plano gratuito do Render. Após alguns minutos sem acessos o servidor entra em repouso, e o primeiro acesso seguinte pode levar cerca de 1 minuto.

## Funcionalidades

- **Autenticação:** cadastro e login com senha criptografada e sessão por token.
- **Perfil:** peso, altura, idade, sexo, nível de atividade e objetivo (perder peso, manter ou ganhar massa).
- **Hidratação:** meta diária personalizada, registro rápido de 250 ml e 500 ml, desfazer e progresso em anel.
- **Nutrição:** plano de refeições com quantidades em gramas calculadas conforme a necessidade calórica de cada pessoa.
- **Exercícios:** treinos (cardio, musculação e alongamento) divididos por exercício, cada um com vídeo demonstrativo e estimativa de calorias gastas.
- **Sono:** registro dos horários de dormir e acordar, com nota de qualidade.
- **Painel:** visão diária de água, calorias, treinos e sono, além do histórico de hidratação dos últimos 7 dias.
- **Virada de dia automática:** o painel de cada dia começa zerado e os dias anteriores ficam registrados no histórico.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Front-end | HTML, CSS e JavaScript puro |
| Backend | Node.js e Express |
| Banco de dados | PostgreSQL (Neon) |
| Autenticação | bcryptjs e JSON Web Token (JWT) |
| Hospedagem | Render (aplicação) e Neon (banco) |

## Arquitetura

```
Navegador  ──HTTP/JSON──>  Express (API + arquivos estáticos)  ──SQL──>  PostgreSQL (Neon)
```

O mesmo servidor Express entrega o site (pasta `public/`) e a API (`/api/...`). Todas as regras de negócio e cálculos ficam no servidor; o navegador apenas exibe os resultados.

## Estrutura do projeto

```
vitalsync/
├── server.js          # API, regras de negócio e acesso ao banco
├── catalogo.js        # refeições e exercícios (aqui entram os vídeos)
├── package.json
├── .env.example       # modelo das variáveis de ambiente
└── public/
    ├── index.html     # telas do site
    ├── css/style.css
    ├── js/app.js      # interface e comunicação com a API
    └── assets/        # logo e ícone
```

## Regras de negócio

- **Meta de água:** 35 ml por kg de peso.
- **Meta de calorias:** gasto basal pela fórmula de Mifflin-St Jeor, multiplicado pelo fator de atividade (sedentário 1,2; leve 1,375; moderado 1,55; intenso 1,725), com ajuste de -400 kcal para perder peso e +400 kcal para ganhar massa. O mínimo é 1.200 kcal.
- **Distribuição das refeições:** café da manhã 25%, almoço 35%, lanches 15% e jantar 25% da meta diária. As porções são escaladas para atingir essa fatia.
- **Saldo calórico:** meta - calorias das refeições marcadas + calorias dos exercícios concluídos.
- **Nota de sono (0 a 100):** considera a duração em relação a 8h30 e o horário de dormir em relação a 23h00.

## Como executar localmente

Pré-requisitos: [Node.js](https://nodejs.org) 20.6 ou superior (versão LTS) e um banco PostgreSQL. A opção mais simples é um projeto gratuito no [Neon](https://neon.com).

```bash
git clone URL_DO_REPOSITORIO
cd vitalsync
npm install
cp .env.example .env     # no Windows (PowerShell): copy .env.example .env
```

Edite o arquivo `.env` com a connection string do banco e um segredo para o JWT, e então:

```bash
npm run dev
```

Acesse `http://localhost:3000`.

## Variáveis de ambiente

| Variável | Descrição |
|---|---|
| `DATABASE_URL` | Connection string do PostgreSQL (`postgresql://...`) |
| `JWT_SECRET` | Texto longo e aleatório usado para assinar os tokens de sessão |
| `PORT` | Porta do servidor (opcional; o Render define automaticamente) |

O arquivo `.env` contém credenciais e **não deve ser enviado ao GitHub** (já está no `.gitignore`).

## Deploy

1. Crie o banco no Neon e copie a connection string.
2. Envie o código para um repositório no GitHub.
3. No Render, crie um **Web Service** a partir do repositório com:
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Variáveis de ambiente: `DATABASE_URL` e `JWT_SECRET`

As tabelas são criadas automaticamente na primeira execução.

## API

Todas as rotas, exceto cadastro e login, exigem o cabeçalho `Authorization: Bearer <token>`.

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/registro` | Cria a conta e retorna o token |
| POST | `/api/login` | Autentica e retorna o token |
| GET | `/api/estado` | Perfil, painel do dia e histórico |
| PUT | `/api/perfil` | Salva ou atualiza o perfil |
| POST | `/api/agua` | Registra água (`ml`: 250, 500 ou -250) |
| POST | `/api/marcar` | Marca refeição (`ref`) ou exercício (`ex`) como feito |
| PUT | `/api/sono` | Registra horários de sono |

## Personalização

Os vídeos dos exercícios são configurados no campo `video` de cada item em `catalogo.js`:

- **YouTube:** use o link do vídeo (o site converte para o formato de incorporação). O vídeo precisa permitir incorporação em outros sites.
- **Arquivo local:** salve em `public/videos/` e use `video: 'videos/nome.mp4'` (formato MP4 com codec H.264).

Os cardápios e exercícios de exemplo também podem ser alterados nesse mesmo arquivo.

## Limitações e próximos passos

- O token de sessão fica no `localStorage` do navegador.
- Não há recuperação de senha nem limite de tentativas de login.
- Os cardápios são fixos, com quantidades ajustadas por usuário.
- No plano gratuito do Render, o servidor entra em repouso quando não há acessos.

## Equipe

- Luccas Moreira Rodrigues
- Lucas de Freitas Moura
- Paulo Robert Santos Barbosa
- Ryhan Mendes da Silva


Projeto acadêmico desenvolvido para a disciplina Laboratorio de Engenharia de Software do curso de Análise e Desenvolvimento de Sistemas na Fatec Guarulhos
