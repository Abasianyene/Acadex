import { Exam } from '../types/exam';

export const SEED_EXAMS: Exam[] = [
  {
    id: 'cs-algorithms-101',
    title: 'Data Structures & Algorithms Foundations',
    subject: 'Computer Science',
    description:
      'Core asymptotic analysis, tree traversal, graph search, short-answer theory, and hash table collision strategies.',
    mode: 'exam',
    durationMinutes: 15,
    passingScore: 70,
    tabSwitchDetection: true,
    createdAt: '2026-01-15T09:00:00Z',
    questions: [
      {
        id: 'cs-q1',
        type: 'single',
        topic: 'Asymptotic Complexity',
        prompt:
          'What is the worst-case time complexity of searching for an element in a balanced binary search tree (such as an AVL or Red-Black tree) with n nodes?',
        options: [
          { id: 'a', text: 'O(1)' },
          { id: 'b', text: 'O(log n)' },
          { id: 'c', text: 'O(n)' },
          { id: 'd', text: 'O(n log n)' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'Self-balancing binary search trees guarantee height O(log n), so each comparison eliminates roughly half of the remaining subtree.',
      },
      {
        id: 'cs-q2',
        type: 'single',
        topic: 'Graph Traversal',
        prompt:
          'Which data structure is used internally to track the frontier in a standard Breadth-First Search (BFS)?',
        options: [
          { id: 'a', text: 'LIFO Stack' },
          { id: 'b', text: 'FIFO Queue' },
          { id: 'c', text: 'Disjoint-Set Union' },
          { id: 'd', text: 'Max-Heap' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'BFS visits vertices in non-decreasing order of edge distance from the source, which requires a First-In, First-Out (FIFO) queue.',
      },
      {
        id: 'cs-q3',
        type: 'multiple',
        topic: 'Sorting Algorithms',
        allowPartialCredit: true,
        prompt:
          'Select all sorting algorithms below that are stable in their standard textbook implementations.',
        options: [
          { id: 'a', text: 'Merge Sort' },
          { id: 'b', text: 'Insertion Sort' },
          { id: 'c', text: 'Heapsort' },
          { id: 'd', text: 'Counting Sort' },
        ],
        correctOptionIds: ['a', 'b', 'd'],
        points: 3,
        explanation:
          'Merge Sort, Insertion Sort, and Counting Sort preserve the relative order of equal keys. Standard Heapsort swaps non-adjacent elements across the heap and is not stable.',
      },
      {
        id: 'cs-q4',
        type: 'single',
        topic: 'Recurrence Relations',
        prompt: 'What is the asymptotic solution to the recurrence below?',
        codeSnippet: 'T(n) = 2T(n / 2) + O(n)',
        options: [
          { id: 'a', text: 'O(n)' },
          { id: 'b', text: 'O(n log n)' },
          { id: 'c', text: 'O(n²)' },
          { id: 'd', text: 'O(log n)' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'By Case 2 of the Master Theorem (a = 2, b = 2, f(n) = Θ(n^log_2(2))), T(n) = Θ(n log n).',
      },
      {
        id: 'cs-q5',
        type: 'boolean',
        topic: 'Shortest Paths',
        prompt:
          'Dijkstra’s algorithm always produces correct shortest paths even when the graph contains negative edge weights.',
        options: [
          { id: 'true', text: 'True' },
          { id: 'false', text: 'False' },
        ],
        correctOptionIds: ['false'],
        points: 1,
        explanation:
          'Dijkstra’s greedy relaxation assumes path weights never decrease when extending a path. Negative edge weights require Bellman-Ford.',
      },
      {
        id: 'cs-q6',
        type: 'single',
        topic: 'Hashing',
        prompt:
          'In open addressing with linear probing, what phenomenon degrades lookup performance as the load factor approaches 1?',
        options: [
          { id: 'a', text: 'Primary clustering' },
          { id: 'b', text: 'Stack overflow' },
          { id: 'c', text: 'Tree rotation imbalance' },
          { id: 'd', text: 'Pointer chasing' },
        ],
        correctOptionIds: ['a'],
        points: 2,
        explanation:
          'Linear probing checks consecutive slots (h(k) + i) mod m, causing occupied runs to coalesce into long contiguous blocks known as primary clustering.',
      },
      {
        id: 'cs-q7',
        type: 'single',
        topic: 'Tree Traversal',
        prompt:
          'Which traversal of a Binary Search Tree outputs node keys in sorted ascending order?',
        options: [
          { id: 'a', text: 'Pre-order (Root, Left, Right)' },
          { id: 'b', text: 'In-order (Left, Root, Right)' },
          { id: 'c', text: 'Post-order (Left, Right, Root)' },
          { id: 'd', text: 'Level-order' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'Because all keys in the left subtree are smaller and all keys in the right subtree are larger, an in-order traversal visits keys in ascending order.',
      },
      {
        id: 'cs-q8',
        type: 'multiple',
        topic: 'Dynamic Programming',
        allowPartialCredit: true,
        prompt:
          'Which two properties must a problem exhibit to be solved effectively using Dynamic Programming?',
        options: [
          { id: 'a', text: 'Overlapping subproblems' },
          { id: 'b', text: 'Optimal substructure' },
          { id: 'c', text: 'Bipartite graph structure' },
          { id: 'd', text: 'Constant space requirement' },
        ],
        correctOptionIds: ['a', 'b'],
        points: 2,
        explanation:
          'Dynamic Programming relies on optimal substructure (optimal solutions compose from optimal sub-solutions) and overlapping subproblems (sub-solutions can be memoized).',
      },
      {
        id: 'cs-q9',
        type: 'short_answer',
        topic: 'Shortest Paths',
        prompt:
          'Name the dynamic programming algorithm that computes all-pairs shortest paths in a weighted directed graph in O(V³) time.',
        options: [],
        correctOptionIds: [],
        acceptedAnswers: ['Floyd-Warshall', 'Floyd Warshall', 'Floyd–Warshall'],
        caseSensitive: false,
        points: 2,
        explanation:
          'The Floyd-Warshall algorithm iteratively considers every vertex k as an intermediate node between all pairs (i, j) in O(V³) time.',
      },
    ],
  },
  {
    id: 'math-linear-algebra',
    title: 'Linear Algebra & Matrix Mechanics',
    subject: 'Mathematics',
    description:
      'Vector spaces, eigenvalues, determinants, orthogonality, and linear transformations.',
    mode: 'exam',
    durationMinutes: 12,
    passingScore: 65,
    tabSwitchDetection: true,
    createdAt: '2026-01-18T11:30:00Z',
    questions: [
      {
        id: 'math-q1',
        type: 'single',
        topic: 'Determinants',
        prompt: 'What is the determinant of the 2×2 matrix A shown below?',
        codeSnippet: 'A = [ 4  2 ]\n    [ 1  3 ]',
        options: [
          { id: 'a', text: '10' },
          { id: 'b', text: '14' },
          { id: 'c', text: '8' },
          { id: 'd', text: '-10' },
        ],
        correctOptionIds: ['a'],
        points: 2,
        explanation: 'det(A) = (4 × 3) - (2 × 1) = 12 - 2 = 10.',
      },
      {
        id: 'math-q2',
        type: 'single',
        topic: 'Rank & Nullity',
        prompt:
          'If a 4×6 matrix A has rank 3, what is the dimension of its null space (nullity)?',
        options: [
          { id: 'a', text: '1' },
          { id: 'b', text: '2' },
          { id: 'c', text: '3' },
          { id: 'd', text: '4' },
        ],
        correctOptionIds: ['c'],
        points: 2,
        explanation:
          'By the Rank-Nullity Theorem, rank(A) + nullity(A) = number of columns = 6. Therefore, nullity(A) = 6 - 3 = 3.',
      },
      {
        id: 'math-q3',
        type: 'boolean',
        topic: 'Invertibility',
        prompt: 'A square matrix is invertible if and only if zero is not one of its eigenvalues.',
        options: [
          { id: 'true', text: 'True' },
          { id: 'false', text: 'False' },
        ],
        correctOptionIds: ['true'],
        points: 1,
        explanation:
          'An eigenvalue of 0 implies Av = 0 has a non-trivial solution v ≠ 0, meaning A is singular (det(A) = 0).',
      },
      {
        id: 'math-q4',
        type: 'single',
        topic: 'Orthogonality',
        prompt: 'Which pair of vectors in R³ is orthogonal?',
        options: [
          { id: 'a', text: '(1, 2, -1) and (2, 0, 2)' },
          { id: 'b', text: '(1, 1, 1) and (1, 0, 1)' },
          { id: 'c', text: '(3, -1, 2) and (1, 1, 1)' },
          { id: 'd', text: '(2, 4, 0) and (1, 2, 0)' },
        ],
        correctOptionIds: ['a'],
        points: 2,
        explanation:
          'The dot product of (1, 2, -1) and (2, 0, 2) is (1)(2) + (2)(0) + (-1)(2) = 2 + 0 - 2 = 0.',
      },
      {
        id: 'math-q5',
        type: 'multiple',
        topic: 'Symmetric Matrices',
        allowPartialCredit: true,
        prompt: 'Which statements are always true for any real symmetric matrix S (S = Sᵀ)?',
        options: [
          { id: 'a', text: 'All eigenvalues of S are real numbers' },
          { id: 'b', text: 'Eigenvectors from distinct eigenvalues are orthogonal' },
          { id: 'c', text: 'All eigenvalues of S are strictly positive' },
          { id: 'd', text: 'S is orthogonally diagonalizable' },
        ],
        correctOptionIds: ['a', 'b', 'd'],
        points: 3,
        explanation:
          'By the Spectral Theorem, real symmetric matrices have real eigenvalues, orthogonal eigenspaces, and are orthogonally diagonalizable. Eigenvalues need not be positive unless S is positive-definite.',
      },
      {
        id: 'math-q6',
        type: 'single',
        topic: 'Eigenvalues & Trace',
        prompt:
          'If a 3×3 matrix has eigenvalues λ₁ = 2, λ₂ = -1, and λ₃ = 5, what is the trace of the matrix?',
        options: [
          { id: 'a', text: '-10' },
          { id: 'b', text: '6' },
          { id: 'c', text: '8' },
          { id: 'd', text: '10' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'The trace of a matrix equals the sum of its eigenvalues: 2 + (-1) + 5 = 6.',
      },
      {
        id: 'math-q7',
        type: 'short_answer',
        topic: 'Determinants',
        prompt: 'What is the determinant of any n×n identity matrix Iₙ?',
        options: [],
        correctOptionIds: [],
        acceptedAnswers: ['1', 'one'],
        caseSensitive: false,
        points: 1,
        explanation:
          'The identity matrix is diagonal with 1s along the main diagonal, so its determinant is always 1.',
      },
    ],
  },
  {
    id: 'bio-cell-genetics',
    title: 'Molecular Cell Biology & Genetics',
    subject: 'Biology',
    description:
      'Practice quiz covering transcription, translation, organelle function, and Mendelian inheritance.',
    mode: 'practice',
    durationMinutes: 10,
    passingScore: 60,
    createdAt: '2026-01-20T14:00:00Z',
    questions: [
      {
        id: 'bio-q1',
        type: 'single',
        topic: 'Gene Expression',
        prompt:
          'Which enzyme synthesizes a complementary RNA strand from a DNA template during transcription?',
        options: [
          { id: 'a', text: 'DNA helicase' },
          { id: 'b', text: 'RNA polymerase' },
          { id: 'c', text: 'DNA ligase' },
          { id: 'd', text: 'Reverse transcriptase' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'RNA polymerase unwinds the DNA locally and catalyzes the synthesis of mRNA in the 5′ to 3′ direction.',
      },
      {
        id: 'bio-q2',
        type: 'boolean',
        topic: 'Cellular Respiration',
        prompt:
          'Glycolysis takes place in the cytosol and does not directly require molecular oxygen to proceed.',
        options: [
          { id: 'true', text: 'True' },
          { id: 'false', text: 'False' },
        ],
        correctOptionIds: ['true'],
        points: 1,
        explanation:
          'Glycolysis occurs in the cytosol across both aerobic and anaerobic organisms without requiring O₂.',
      },
      {
        id: 'bio-q3',
        type: 'single',
        topic: 'Genetic Code',
        prompt:
          'If a template DNA strand reads 3′-TACGGCATG-5′, what is the corresponding mRNA sequence?',
        options: [
          { id: 'a', text: '5′-AUGCCGUAC-3′' },
          { id: 'b', text: '5′-ATGCCGTAC-3′' },
          { id: 'c', text: '3′-AUGCCGUAC-5′' },
          { id: 'd', text: '5′-UACGGCUGA-3′' },
        ],
        correctOptionIds: ['a'],
        points: 2,
        explanation:
          'RNA pairs A→U, T→A, C→G, G→C antiparallel to 3′-TACGGCATG-5′, yielding 5′-AUGCCGUAC-3′.',
      },
      {
        id: 'bio-q4',
        type: 'multiple',
        topic: 'Organelles',
        allowPartialCredit: true,
        prompt:
          'Which organelles in eukaryotic cells contain their own circular DNA and 70S-like ribosomes?',
        options: [
          { id: 'a', text: 'Mitochondria' },
          { id: 'b', text: 'Chloroplasts' },
          { id: 'c', text: 'Golgi apparatus' },
          { id: 'd', text: 'Peroxisomes' },
        ],
        correctOptionIds: ['a', 'b'],
        points: 2,
        explanation:
          'Endosymbiotic theory explains why mitochondria and chloroplasts retain circular genomes and prokaryotic-type ribosomes.',
      },
      {
        id: 'bio-q5',
        type: 'single',
        topic: 'Mendelian Genetics',
        prompt:
          'In a monohybrid cross between two heterozygous individuals (Aa × Aa), what fraction of offspring are expected to show the dominant phenotype?',
        options: [
          { id: 'a', text: '1/4 (25%)' },
          { id: 'b', text: '1/2 (50%)' },
          { id: 'c', text: '3/4 (75%)' },
          { id: 'd', text: '100%' },
        ],
        correctOptionIds: ['c'],
        points: 2,
        explanation:
          'Genotypic ratio is 1 AA : 2 Aa : 1 aa, so 3 out of 4 offspring express the dominant allele.',
      },
    ],
  },
  {
    id: 'econ-macro-principles',
    title: 'Macroeconomics & Monetary Policy',
    subject: 'Economics',
    description:
      'Quick assessment on GDP accounting, central bank tools, inflation dynamics, and fiscal multipliers.',
    mode: 'practice',
    durationMinutes: 8,
    passingScore: 70,
    createdAt: '2026-01-22T16:15:00Z',
    questions: [
      {
        id: 'econ-q1',
        type: 'single',
        topic: 'National Accounting',
        prompt:
          'Which component is NOT included in the expenditure approach to Gross Domestic Product (GDP = C + I + G + NX)?',
        options: [
          { id: 'a', text: 'Household consumption of new appliances' },
          { id: 'b', text: 'Government transfer payments such as pensions' },
          { id: 'c', text: 'Business investment in new machinery' },
          { id: 'd', text: 'Net exports of manufactured goods' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'Transfer payments redistribute existing income rather than purchasing newly produced final goods or services, so they are excluded from G.',
      },
      {
        id: 'econ-q2',
        type: 'single',
        topic: 'Monetary Policy',
        prompt:
          'When a central bank conducts expansionary open-market operations, what action does it take?',
        options: [
          { id: 'a', text: 'Sells government bonds to commercial banks' },
          { id: 'b', text: 'Purchases government bonds to inject reserves' },
          { id: 'c', text: 'Raises the reserve requirement ratio' },
          { id: 'd', text: 'Increases corporate income tax rates' },
        ],
        correctOptionIds: ['b'],
        points: 2,
        explanation:
          'Buying government securities adds reserves to the banking system, expanding the money supply and lowering short-term interest rates.',
      },
      {
        id: 'econ-q3',
        type: 'boolean',
        topic: 'Inflation & Interest Rates',
        prompt:
          'According to the Fisher equation, the approximate real interest rate equals the nominal interest rate minus the expected inflation rate.',
        options: [
          { id: 'true', text: 'True' },
          { id: 'false', text: 'False' },
        ],
        correctOptionIds: ['true'],
        points: 1,
        explanation:
          'The Fisher approximation states r ≈ i − πᵉ, adjusting nominal returns for expected purchasing-power erosion.',
      },
      {
        id: 'econ-q4',
        type: 'single',
        topic: 'Fiscal Multiplier',
        prompt:
          'In a simple Keynesian model without taxes or imports, if the marginal propensity to consume (MPC) is 0.75, what is the spending multiplier?',
        options: [
          { id: 'a', text: '1.33' },
          { id: 'b', text: '3.0' },
          { id: 'c', text: '4.0' },
          { id: 'd', text: '0.75' },
        ],
        correctOptionIds: ['c'],
        points: 2,
        explanation: 'The spending multiplier is 1 / (1 − MPC) = 1 / (1 − 0.75) = 1 / 0.25 = 4.0.',
      },
      {
        id: 'econ-q5',
        type: 'multiple',
        topic: 'Unemployment Types',
        allowPartialCredit: true,
        prompt:
          'Which categories contribute to the natural rate of unemployment even when the macroeconomy is at full employment?',
        options: [
          { id: 'a', text: 'Frictional unemployment' },
          { id: 'b', text: 'Structural unemployment' },
          { id: 'c', text: 'Cyclical unemployment' },
        ],
        correctOptionIds: ['a', 'b'],
        points: 2,
        explanation:
          'The natural rate consists of frictional (job search) and structural (skill/location mismatch) unemployment; cyclical unemployment arises during downturns.',
      },
    ],
  },
];
