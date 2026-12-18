<?php
// Generates sample-symbols-request.ndjson with a php_profiler build that has the `symbols` message:
//   php -d extension=/path/php_profiler.so -d php_profiler.enable=1 -d php_profiler.stream=file \
//       -d php_profiler.output_dir=/tmp/out gen-symbols-request.php   (then cat /tmp/out/stacks.*.ndjson)
namespace Shop\Orders;

class OrderRepository
{
    public function __construct(private \PDO $db) {}

    public function findWithCustomer(array $ids): array
    {
        $in = implode(',', array_fill(0, count($ids), '?'));
        $st = $this->db->prepare(
            'SELECT `orders`.`ID_ORDER`, `orders`.`ID_CUSTOMER`, `orders`.`TOTAL`, `orders`.`CREATED_AT`, '
            . '`customers`.`NAME`, `customers`.`EMAIL` FROM `orders` INNER JOIN `customers` ON `orders`.`ID_CUSTOMER` = `customers`.`ID_CUSTOMER` '
            . "WHERE `orders`.`ID_ORDER` IN ($in) AND `orders`.`TOTAL` > ? ORDER BY `orders`.`CREATED_AT` DESC LIMIT 50"
        );
        $st->execute([...$ids, 0]);
        return $st->fetchAll();
    }
}

class OrderController
{
    public function show(OrderRepository $repo): int
    {
        return count($repo->findWithCustomer([1, 2, 3]));
    }
}

function boot(): \PDO
{
    $db = new \PDO('sqlite::memory:');
    $db->exec('CREATE TABLE orders (ID_ORDER INTEGER, ID_CUSTOMER INTEGER, TOTAL INTEGER, CREATED_AT TEXT)');
    $db->exec('CREATE TABLE customers (ID_CUSTOMER INTEGER, NAME TEXT, EMAIL TEXT)');
    return $db;
}

echo (new OrderController())->show(new OrderRepository(boot())), "\n";
